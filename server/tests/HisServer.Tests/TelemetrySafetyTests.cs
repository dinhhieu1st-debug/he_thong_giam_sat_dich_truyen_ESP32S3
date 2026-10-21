using HisServer.Domain;
using HisServer.Ingestion;
using Xunit;

namespace HisServer.Tests;

public sealed class TelemetrySafetyTests
{
    private static string Json(int spo2=98, int hr=78, int finalLevel=1,
        bool hrSignal=true, bool spo2Signal=true, bool flowSignal=true, bool dropsSignal=true) => $$"""
        {"bedId":"TEST-01","room":"Lab","spo2":{{spo2}},"heart_rate":{{hr}},
         "drop_rate":100,"drops_per_min":60,"weight_g":900,
         "hr_signal":{{hrSignal.ToString().ToLowerInvariant()}},
         "spo2_signal":{{spo2Signal.ToString().ToLowerInvariant()}},
         "flow_signal":{{flowSignal.ToString().ToLowerInvariant()}},
         "drops_signal":{{dropsSignal.ToString().ToLowerInvariant()}},
         "monitoring":true,"alerts_armed":true,"final_alert_level":{{finalLevel}}}
        """;

    [Fact]
    public void Normal_simulated_telemetry_is_stable()
    {
        var reading=BedDataParser.Parse(Json());
        Assert.Equal(BedStatus.Stable,
            VitalsStatusEvaluator.Evaluate(reading,VitalsStatusEvaluator.MetricHysteresis.None));
    }

    [Fact]
    public void Canonical_critical_spo2_names_the_real_cause()
    {
        var reading=BedDataParser.Parse(Json(spo2:83,finalLevel:3));
        var alert=VitalsStatusEvaluator.DescribeAlert(reading,VitalsStatusEvaluator.MetricHysteresis.None);
        Assert.Equal("SPO2_LOW_CRITICAL",alert.AlertType);
        Assert.Contains("83%",alert.Message);
    }

    [Fact]
    public void Missing_probe_is_not_misread_as_spo2_zero()
    {
        var reading=BedDataParser.Parse(Json(spo2:0,hr:0,finalLevel:2,hrSignal:false,spo2Signal:false));
        var alert=VitalsStatusEvaluator.DescribeAlert(reading,VitalsStatusEvaluator.MetricHysteresis.None);
        Assert.Equal("SENSOR_DISCONNECTED",alert.AlertType);
        Assert.DoesNotContain("0%",alert.Message);
    }

    [Fact]
    public void Decimal_sensor_values_are_rounded_not_replaced_by_zero()
    {
        var reading=BedDataParser.Parse("""
            {"bedId":"TEST-01","spo2":98.4,"heart_rate":77.6,"drop_rate":99.6}
            """);
        Assert.Equal(98,reading.Spo2);
        Assert.Equal(78,reading.HeartRate);
        Assert.Equal(100,reading.DripRate);
    }

    [Fact]
    public void Standby_never_raises_from_garbage_sensor_values()
    {
        var reading=BedDataParser.Parse("""
            {"bedId":"TEST-01","spo2":0,"heart_rate":0,"drop_rate":0,
             "hr_signal":false,"spo2_signal":false,"flow_signal":false,
             "drops_signal":false,"monitoring":false,"final_alert_level":3}
            """);
        Assert.Equal(BedStatus.Stable,
            VitalsStatusEvaluator.Evaluate(reading,VitalsStatusEvaluator.MetricHysteresis.None));
    }

    [Fact]
    public void Reconnect_does_not_duplicate_the_same_active_incident()
    {
        Assert.False(AlertTransitionTracker.ShouldRaiseAlert(
            BedStatus.Offline,BedStatus.Critical,BedStatus.Critical));
        Assert.True(AlertTransitionTracker.ShouldRaiseAlert(
            BedStatus.Offline,BedStatus.Critical,BedStatus.Stable));
        Assert.True(AlertTransitionTracker.ShouldRaiseAlert(
            BedStatus.Offline,BedStatus.Critical,null));
    }

    [Fact]
    public void Non_object_json_is_rejected_cleanly()
    {
        Assert.Throws<System.Text.Json.JsonException>(()=>BedDataParser.Parse("[]"));
    }
}
