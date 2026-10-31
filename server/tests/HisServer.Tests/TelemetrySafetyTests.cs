using HisServer.Domain;
using HisServer.Ingestion;
using HisServer.Models;
using Xunit;

namespace HisServer.Tests;

public sealed class TelemetrySafetyTests
{
    private static string Json(int spo2 = 98, int heartRate = 78, int finalLevel = 1,
        bool heartSignal = true, bool spo2Signal = true) => $$"""
        {"bedId":"TEST-01","room":"Lab","spo2":{{spo2}},"heart_rate":{{heartRate}},
         "drop_rate":100,"drops_per_min":60,"weight_g":900,
         "hr_signal":{{heartSignal.ToString().ToLowerInvariant()}},
         "spo2_signal":{{spo2Signal.ToString().ToLowerInvariant()}},
         "flow_signal":true,"drops_signal":true,"monitoring":true,
         "alerts_armed":true,"final_alert_level":{{finalLevel}}}
        """;

    [Fact]
    public void NormalTelemetryIsStable()
    {
        var reading = BedDataParser.Parse(Json());
        Assert.Equal(BedStatus.Stable,
            VitalsStatusEvaluator.Evaluate(reading, VitalsStatusEvaluator.MetricHysteresis.None));
    }

    [Fact]
    public void CriticalSpo2IsReportedAsCritical()
    {
        var reading = BedDataParser.Parse(Json(spo2: 83, finalLevel: 3));
        var alert = VitalsStatusEvaluator.DescribeAlert(
            reading, VitalsStatusEvaluator.MetricHysteresis.None);
        // The stable main server keeps the legacy generic alert code.
        Assert.Equal("CRITICAL", alert.AlertType);
        Assert.False(string.IsNullOrWhiteSpace(alert.Message));
    }

    [Fact]
    public void MissingProbeIsNotReportedAsZeroSpo2()
    {
        var reading = BedDataParser.Parse(Json(
            spo2: 0, heartRate: 0, finalLevel: 2, heartSignal: false, spo2Signal: false));
        var alert = VitalsStatusEvaluator.DescribeAlert(
            reading, VitalsStatusEvaluator.MetricHysteresis.None);
        Assert.Equal("SENSOR_DISCONNECTED", alert.AlertType);
        Assert.DoesNotContain("0%", alert.Message);
    }

    [Fact]
    public void MissingDropSensorDoesNotClaimVitalsSignalsAreMissing()
    {
        var reading = BedDataParser.Parse("""
            {"bedId":"TEST-01","room":"Lab","spo2":99,"heart_rate":106,
             "drop_rate":0,"hr_signal":true,"spo2_signal":true,
             "flow_signal":true,"drops_signal":false,"monitoring":true,
             "alerts_armed":true,"final_alert_level":3,"alert_level":3,
             "patient_branch":true,"line_branch":true,"line_state":0,
             "vitals_anomaly":true,"drip_anomaly":false}
            """);

        var alert = VitalsStatusEvaluator.DescribeAlert(
            reading, VitalsStatusEvaluator.MetricHysteresis.None);

        Assert.Equal("SENSOR_DISCONNECTED", alert.AlertType);
        Assert.Contains("Mất tín hiệu: cảm biến giọt", alert.Message);
        Assert.Contains("AI dự báo nguy cơ nhịp tim/SpO₂", alert.Message);
        Assert.DoesNotContain("mất nhịp tim", alert.Message, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("sinh hiệu bệnh nhân bình thường", alert.Message, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("Nhánh sinh hiệu", alert.Message, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("Đường truyền dịch bất thường", alert.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public void DropOnlyAlertContainsNoVitalsCause()
    {
        var reading = BedDataParser.Parse("""
            {"bedId":"TEST-01","room":"Lab","spo2":99,"heart_rate":82,
             "drop_rate":0,"hr_signal":true,"spo2_signal":true,
             "flow_signal":true,"drops_signal":false,"monitoring":true,
             "alerts_armed":true,"final_alert_level":2,"alert_level":1,
             "patient_branch":false,"line_branch":true,"line_state":0,
             "vitals_anomaly":false,"drip_anomaly":true}
            """);

        var alert = VitalsStatusEvaluator.DescribeAlert(
            reading, VitalsStatusEvaluator.MetricHysteresis.None);

        Assert.Contains("cảm biến giọt", alert.Message, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("nhịp tim", alert.Message, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("SpO₂", alert.Message, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("sinh hiệu", alert.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public void DecimalSensorValuesAreRounded()
    {
        var reading = BedDataParser.Parse("""
            {"bedId":"TEST-01","spo2":98.4,"heart_rate":77.6,"drop_rate":99.6}
            """);
        Assert.Equal(98, reading.Spo2);
        Assert.Equal(78, reading.HeartRate);
        Assert.Equal(100, reading.DripRate);
    }

    [Fact]
    public void AlertIsCreatedOnlyOnRelevantTransition()
    {
        Assert.True(AlertTransitionTracker.ShouldRaiseAlert(BedStatus.Stable, BedStatus.Warning));
        Assert.True(AlertTransitionTracker.ShouldRaiseAlert(BedStatus.Warning, BedStatus.Critical));
        Assert.False(AlertTransitionTracker.ShouldRaiseAlert(BedStatus.Critical, BedStatus.Warning));
        Assert.False(AlertTransitionTracker.ShouldRaiseAlert(BedStatus.Critical, BedStatus.Critical));
    }

    [Fact]
    public void NonObjectJsonIsRejected()
    {
        Assert.Throws<InvalidOperationException>(() => BedDataParser.Parse("[]"));
    }

    [Fact]
    public void OneFrameWarningIsNotExposed()
    {
        var stabilizer = new BedStatusStabilizer();
        var started = DateTime.UtcNow;

        Assert.Equal(BedStatus.Stable, stabilizer.Confirm(
            "TEST-01", BedStatus.Stable, BedStatus.Warning, ReadingAt(started)));
        Assert.Equal(BedStatus.Stable, stabilizer.Confirm(
            "TEST-01", BedStatus.Stable, BedStatus.Stable, ReadingAt(started.AddMilliseconds(250))));
    }

    [Fact]
    public void SustainedWarningIsConfirmedAfterHalfASecond()
    {
        var stabilizer = new BedStatusStabilizer();
        var started = DateTime.UtcNow;

        Assert.Equal(BedStatus.Stable, stabilizer.Confirm(
            "TEST-01", BedStatus.Stable, BedStatus.Warning, ReadingAt(started)));
        Assert.Equal(BedStatus.Warning, stabilizer.Confirm(
            "TEST-01", BedStatus.Stable, BedStatus.Warning, ReadingAt(started.AddMilliseconds(500))));
    }

    [Fact]
    public void ValidHardVitalsLimitUsesFastConfirmation()
    {
        var stabilizer = new BedStatusStabilizer();
        var started = DateTime.UtcNow;
        var first = ReadingAt(started) with { Spo2 = 83 };
        Assert.Equal(BedStatus.Critical, stabilizer.Confirm(
            "TEST-01", BedStatus.Stable, BedStatus.Critical, first));
    }

    [Fact]
    public void RecoveryMustRemainStableForThreeSeconds()
    {
        var stabilizer = new BedStatusStabilizer();
        var started = DateTime.UtcNow;
        var offsets = new[] { 0, 1, 2 };

        foreach (var seconds in offsets)
        {
            Assert.Equal(BedStatus.Critical, stabilizer.Confirm(
                "TEST-01", BedStatus.Critical, BedStatus.Stable,
                ReadingAt(started.AddSeconds(seconds))));
        }

        Assert.Equal(BedStatus.Stable, stabilizer.Confirm(
            "TEST-01", BedStatus.Critical, BedStatus.Stable,
            ReadingAt(started.AddSeconds(3))));
    }

    [Fact]
    public void TelemetryGapRestartsConfirmation()
    {
        var stabilizer = new BedStatusStabilizer();
        var started = DateTime.UtcNow;

        Assert.Equal(BedStatus.Stable, stabilizer.Confirm(
            "TEST-01", BedStatus.Stable, BedStatus.Warning, ReadingAt(started)));
        Assert.Equal(BedStatus.Stable, stabilizer.Confirm(
            "TEST-01", BedStatus.Stable, BedStatus.Warning, ReadingAt(started.AddSeconds(6))));
        Assert.Equal(BedStatus.Stable, stabilizer.Confirm(
            "TEST-01", BedStatus.Stable, BedStatus.Warning, ReadingAt(started.AddMilliseconds(6250))));
        Assert.Equal(BedStatus.Warning, stabilizer.Confirm(
            "TEST-01", BedStatus.Stable, BedStatus.Warning, ReadingAt(started.AddMilliseconds(6500))));
    }

    [Fact]
    public void StoppingMonitoringClearsStatusImmediately()
    {
        var stabilizer = new BedStatusStabilizer();
        var reading = ReadingAt(DateTime.UtcNow) with { Monitoring = false };

        Assert.Equal(BedStatus.Stable, stabilizer.Confirm(
            "TEST-01", BedStatus.Critical, BedStatus.Stable, reading));
    }

    private static BedReading ReadingAt(DateTime timestamp) => new(
        "TEST-01", "Phòng thử nghiệm", 98, 78, 60, timestamp,
        HeartRateSignal: true, Spo2Signal: true, FlowSignal: true,
        DripRateSignal: true, Monitoring: true, AlertsArmed: true);
}
