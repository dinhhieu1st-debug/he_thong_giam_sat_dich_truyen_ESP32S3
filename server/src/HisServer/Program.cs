using HisServer.Api;
using HisServer.Data;
using HisServer.Domain;
using HisServer.Hubs;
using HisServer.Ingestion;
using HisServer.Models;
using HisServer.Services;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.HttpOverrides;
using System.Text.Json;

var builder = WebApplication.CreateBuilder(args);

// Keep local runs independent of the privileged Windows Event Log. Console
// and debug output contain the same application diagnostics and work for a
// normal user account on both Windows and Linux.
builder.Logging.ClearProviders();
builder.Logging.AddConsole();
builder.Logging.AddDebug();

// Cloudflare Tunnel terminates HTTPS and forwards to this process over local
// HTTP. Trust the standard forwarded headers from the local proxy so redirects,
// authentication cookies and generated URLs retain the public HTTPS scheme.
// ASP.NET Core's default KnownProxies list trusts loopback only, which matches a
// cloudflared process running on this machine without trusting arbitrary peers.
builder.Services.Configure<ForwardedHeadersOptions>(options =>
{
    options.ForwardedHeaders = ForwardedHeaders.XForwardedFor
                               | ForwardedHeaders.XForwardedProto
                               | ForwardedHeaders.XForwardedHost;
    options.ForwardLimit = 1;
});

// The machine-wide ASP.NET key ring can contain DPAPI keys created by another
// Windows account (for example an elevated/admin launch). Such a key makes
// cookie authentication fail on every request when the app is later run as a
// normal user. On Windows, keep an installation-specific key ring beside the
// deployment and encrypt it for the machine, so both an interactive launch and
// a Windows service account can read it without exposing plaintext keys.
var dataProtection = builder.Services.AddDataProtection()
    .SetApplicationName("HisServer");
if (OperatingSystem.IsWindows())
{
    var dataProtectionPath = Path.Combine(
        builder.Environment.ContentRootPath, ".runtime", "data-protection-keys");
    dataProtection
        .PersistKeysToFileSystem(new DirectoryInfo(dataProtectionPath))
        .ProtectKeysWithDpapi(protectToLocalMachine: true);
}

// Configuration-bound options (see appsettings.json). No hardcoded fallback
// credentials/ports — everything below comes from config or fails fast.
builder.Services.Configure<TcpOptions>(builder.Configuration.GetSection("Tcp"));
builder.Services.Configure<HttpIngestionOptions>(builder.Configuration.GetSection("HttpIngestion"));
builder.Services.Configure<OfflineOptions>(builder.Configuration.GetSection("Offline"));
builder.Services.Configure<VitalsSaveOptions>(builder.Configuration.GetSection("VitalsSave"));
builder.Services.Configure<DeviceHealthOptions>(builder.Configuration.GetSection("DeviceHealth"));
builder.Services.Configure<FirebaseOptions>(builder.Configuration.GetSection("Firebase"));

// Data access
builder.Services.AddSingleton<DbConnectionFactory>();
builder.Services.AddSingleton<BedRepository>();
builder.Services.AddSingleton<DeviceRepository>();
builder.Services.AddSingleton<VitalSampleRepository>();
builder.Services.AddSingleton<AlertRepository>();
builder.Services.AddSingleton<FcmTokenRepository>();
builder.Services.AddSingleton<LogRepository>();
builder.Services.AddSingleton<UserRepository>();
builder.Services.AddSingleton<FaultReportRepository>();

// Domain / services
builder.Services.AddSingleton<BedStateStore>();
builder.Services.AddSingleton<BedConnectionRegistry>();
// Firmware update progress. Singleton and in memory: a transfer does not
// survive a restart, so neither should the record of it - see OtaStatus.
builder.Services.AddSingleton<OtaStatusRegistry>();
builder.Services.AddSingleton<OtaImageStore>();
builder.Services.AddSingleton<VitalsPersistenceCoordinator>();
builder.Services.AddHttpClient<FcmPushService>();

// Real-time + background ingestion
builder.Services.AddSignalR();
builder.Services.AddSingleton<BedTcpIngestionService>();
builder.Services.AddHostedService(serviceProvider =>
    serviceProvider.GetRequiredService<BedTcpIngestionService>());
builder.Services.AddHostedService<OfflineScanService>();
builder.Services.AddHostedService<DeviceOfflineScanService>();

/* Cookie authentication rather than tokens: the browser gets the session for
 * free on every request including the SignalR handshake, with no token to
 * store in JS (and therefore none for a cross-site script to steal). */
builder.Services
    .AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme)
    .AddCookie(options =>
    {
        options.Cookie.Name = "his_session";
        options.Cookie.HttpOnly = true;
        options.Cookie.SameSite = SameSiteMode.Lax;
        // Secure through Cloudflare (X-Forwarded-Proto: https), while keeping
        // direct local HTTP login usable for diagnostics and development.
        options.Cookie.SecurePolicy = CookieSecurePolicy.SameAsRequest;
        options.ExpireTimeSpan = TimeSpan.FromHours(12);   // one shift
        options.SlidingExpiration = true;
        options.LoginPath = "/login.html";

        /* An API call must fail with a status code, not a redirect to a login
         * PAGE: fetch() follows redirects, so the default behaviour hands the
         * caller a 200 with HTML in it, and the UI reports a JSON parse error
         * instead of "you are signed out". */
        options.Events.OnRedirectToLogin = ctx =>
        {
            if (ctx.Request.Path.StartsWithSegments("/api"))
            {
                ctx.Response.StatusCode = StatusCodes.Status401Unauthorized;
                return Task.CompletedTask;
            }
            ctx.Response.Redirect(ctx.RedirectUri);
            return Task.CompletedTask;
        };
        options.Events.OnRedirectToAccessDenied = ctx =>
        {
            ctx.Response.StatusCode = StatusCodes.Status403Forbidden;
            return Task.CompletedTask;
        };
    });

/* One policy per capability, built from the single table in Capabilities.cs.
 * Endpoints ask for a capability; which roles hold it is decided in exactly
 * one place. */
builder.Services.AddAuthorizationBuilder()
    .SetFallbackPolicy(new AuthorizationPolicyBuilder()
        .RequireAuthenticatedUser()
        .Build());

builder.Services.AddAuthorization(options =>
{
    foreach (var capability in Capabilities.All)
    {
        var roles = Enum.GetValues<UserRole>()
            .Where(r => Capabilities.Has(r, capability))
            .Select(r => r.ToString())
            .ToArray();

        options.AddPolicy(capability, policy => policy
            .RequireAuthenticatedUser()
            .RequireRole(roles));
    }
});

builder.Services.AddCors(o => o.AddDefaultPolicy(p => p
    .AllowAnyHeader()
    .AllowAnyMethod()
    .SetIsOriginAllowed(_ => true)
    .AllowCredentials()));

var app = builder.Build();

app.UseForwardedHeaders();
app.UseCors();
app.UseAuthentication();

/* Keep a small audit trail for console bootstrap failures. It deliberately
 * records only path, status and authenticated user name: no query string,
 * cookies, request body or clinical response data. This makes an inert
 * browser distinguishable from an empty ward when diagnosing it on the Pi. */
app.Use(async (context, next) =>
{
    await next();
    var path = context.Request.Path.Value ?? string.Empty;
    if (path.Equals("/api/auth/me", StringComparison.OrdinalIgnoreCase)
        || path.Equals("/api/beds", StringComparison.OrdinalIgnoreCase)
        || path.Equals("/ward-data", StringComparison.OrdinalIgnoreCase)
        || path.StartsWith("/hubs/monitoring", StringComparison.OrdinalIgnoreCase)
        || (path.StartsWith("/js/", StringComparison.OrdinalIgnoreCase)
            && context.Response.StatusCode >= 400))
    {
        app.Logger.LogInformation("Console request {Method} {Path} -> {Status}; user={User}",
            context.Request.Method, path, context.Response.StatusCode,
            context.User.Identity?.Name ?? "anonymous");
    }
});

/* Static files are served by middleware that runs before endpoint routing, so
 * the authorization above does not cover them. Keep the HTML console behind
 * authentication, but allow the non-clinical JS bundles to load. This is
 * important when a browser has a cached index.html after its session expires:
 * session.js must still run, receive 401 from /api/auth/me and redirect to the
 * login page. Blocking the bundle instead leaves a convincing but inert
 * dashboard with every counter stuck at zero. */
app.Use(async (context, next) =>
{
    var path = context.Request.Path.Value ?? "/";
    var isPublic = path.StartsWith("/login", StringComparison.OrdinalIgnoreCase)
                   || path.StartsWith("/css/", StringComparison.OrdinalIgnoreCase)
                   || path.StartsWith("/js/", StringComparison.OrdinalIgnoreCase)
                   || path.StartsWith("/api/", StringComparison.OrdinalIgnoreCase)
                   || path.StartsWith("/healthz", StringComparison.OrdinalIgnoreCase)
                   || path.StartsWith("/hubs/", StringComparison.OrdinalIgnoreCase);

    if (!isPublic && context.User.Identity?.IsAuthenticated != true)
    {
        context.Response.Redirect("/login.html");
        return;
    }

    await next();
});

app.UseDefaultFiles();

/* The UI is plain <script src="js/…"> files with no bundler, so there are no
 * content-hashed filenames to bust a stale cache with. Without an explicit
 * Cache-Control, browsers fall back to HEURISTIC freshness (roughly 10% of the
 * file's age) and will happily keep serving a cached beds.js WITHOUT even
 * revalidating - so a UI change can ship, be served correctly by the server,
 * and still be invisible in the browser until a manual hard-refresh. That is
 * a genuinely confusing failure mode (it looks like the feature was never
 * deployed), so force revalidation instead: the ETag still makes the common
 * case a cheap 304 with no body transfer. */
app.UseStaticFiles(new StaticFileOptions
{
    OnPrepareResponse = ctx =>
    {
        /* Never keep an authenticated HTML shell. Assets may be revalidated,
         * but an old index page must not survive a server restart or network
         * change and masquerade as a working zero-bed dashboard. */
        ctx.Context.Response.Headers.CacheControl =
            ctx.File.Name.EndsWith(".html", StringComparison.OrdinalIgnoreCase)
                ? "no-store"
                : "no-cache, must-revalidate";
    }
});

app.UseRouting();
app.UseAuthorization();

app.MapGet("/healthz", () => Results.Ok(new { status = "ok" })).AllowAnonymous();
app.MapGet("/healthz/beds", (HttpContext context, BedStateStore store) =>
{
    if (context.Connection.RemoteIpAddress is not { } address
        || !System.Net.IPAddress.IsLoopback(address))
        return Results.NotFound();

    return Results.Ok(store.GetAll().OrderBy(b => b.BedId).Select(BedDto.From));
}).AllowAnonymous();
app.MapGet("/ward-data", async (HttpContext context, BedStateStore store) =>
{
    var beds = store.GetAll().OrderBy(b => b.BedId).Select(BedDto.From).ToArray();
    var payload = JsonSerializer.SerializeToUtf8Bytes(beds,
        new JsonSerializerOptions(JsonSerializerDefaults.Web));
    context.Response.StatusCode = StatusCodes.Status200OK;
    context.Response.ContentType = "application/json; charset=utf-8";
    context.Response.ContentLength = payload.Length;
    await context.Response.Body.WriteAsync(payload, context.RequestAborted);
}).RequireAuthorization(Capabilities.ViewWard);
app.MapPost("/api/client-diagnostics", (JsonElement report, HttpContext context) =>
{
    var stage = report.TryGetProperty("stage", out var s) ? s.GetString() : "unknown";
    var detail = report.TryGetProperty("detail", out var d) ? d.GetString() : string.Empty;
    if (detail?.Length > 512) detail = detail[..512];
    app.Logger.LogWarning("Browser diagnostic stage={Stage}; detail={Detail}; user={User}",
        stage, detail, context.User.Identity?.Name ?? "anonymous");
    return Results.Ok();
}).RequireAuthorization();
/* Any signed-in user may connect; WHAT they receive is decided by the
 * capability groups the hub puts them in (see MonitoringHub). Requiring
 * ward.view here would have cut technicians off from device and fault events
 * entirely. */
app.MapHub<MonitoringHub>("/hubs/monitoring").RequireAuthorization();

app.MapAuthEndpoints();
app.MapProfileEndpoints();
app.MapUserEndpoints();
app.MapPatientEndpoints();
app.MapFaultReportEndpoints();
app.MapBedEndpoints();
app.MapAlertEndpoints();
app.MapDeviceEndpoints();
app.MapOtaImageEndpoints();
app.MapMobileEndpoints();
app.MapLogEndpoints();
app.MapSettingsEndpoints();
app.MapIngestionEndpoints();

// Restore in-memory bed state from MySQL on startup so a restart doesn't
// briefly show an empty dashboard.
using (var scope = app.Services.CreateScope())
{
    var bedRepository = scope.ServiceProvider.GetRequiredService<BedRepository>();
    var bedStateStore = scope.ServiceProvider.GetRequiredService<BedStateStore>();
    var logger = scope.ServiceProvider.GetRequiredService<ILogger<Program>>();

    try
    {
        var beds = await bedRepository.LoadAllAsync();
        foreach (var bed in beds)
        {
            bedStateStore.Upsert(bed.BedId, state =>
            {
                state.Room = bed.Room;
                state.Status = bed.Status;
                state.PatientName = bed.PatientName;
                state.PatientCode = bed.PatientCode;
                state.AdmittedAt = bed.AdmittedAt;
                state.Spo2 = bed.Spo2;
                state.HeartRate = bed.HeartRate;
                state.DripRate = bed.DripRate;
                state.FlowRate = bed.FlowRate;
                state.HeartRateSignal = bed.HeartRateSignal;
                state.Spo2Signal = bed.Spo2Signal;
                state.FlowSignal = bed.FlowSignal;
                state.DripRateSignal = bed.DripRateSignal;
                state.LineBlocked = bed.LineBlocked;
                state.AeAlarm = bed.AeAlarm;
                state.WeightG = bed.WeightG;
                state.DropsPerMin = bed.DropsPerMin;
                state.TargetFlowMlH = bed.TargetFlowMlH;
                state.TargetDropsPerMin = bed.TargetDropsPerMin;
                state.TareInProgress = bed.TareInProgress;
                state.TareJustCompleted = bed.TareJustCompleted;
                state.HrBaselineJustCompleted = bed.HrBaselineJustCompleted;
                state.HrBaselineSecondsRemaining = bed.HrBaselineSecondsRemaining;
                state.HrBaselineBpm = bed.HrBaselineBpm;
                state.HrBaselineCapturedAt = bed.HrBaselineCapturedAt;
                state.LastTareCompletedAt = bed.LastTareCompletedAt;
                state.LastSeenTareEventCount = bed.LastSeenTareEventCount;
                state.LastSeenHrBaselineEventCount = bed.LastSeenHrBaselineEventCount;
                state.AlertMessage = bed.AlertMessage;
                state.DeviceId = bed.DeviceId;
                state.LastDataAt = bed.LastDataAt;
            });
        }
        logger.LogInformation("Restored {Count} bed(s) from the database.", beds.Count);
    }
    catch (Exception ex)
    {
        logger.LogWarning(ex, "Could not load existing bed state from the database at startup.");
    }
}

app.Run();
