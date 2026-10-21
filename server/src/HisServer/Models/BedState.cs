using HisServer.Domain;

namespace HisServer.Models;

/// <summary>Current snapshot of a bed — the in-memory and `beds` table source of truth.</summary>
public sealed class BedState
{
    public required string BedId { get; init; }
    public required string Room { get; set; }
    public BedStatus Status { get; set; } = BedStatus.Offline;
    /// <summary>In-memory status immediately before a telemetry timeout. Used
    /// to avoid re-raising the same incident after a brief reconnect.</summary>
    public BedStatus? StatusBeforeOffline { get; set; }
    public int? Spo2 { get; set; }
    public int? HeartRate { get; set; }
    public int? DripRate { get; set; }
    public int? FlowRate { get; set; }
    public bool HeartRateSignal { get; set; } = true;
    public bool Spo2Signal { get; set; } = true;
    public bool FlowSignal { get; set; } = true;
    public bool DripRateSignal { get; set; } = true;
    public bool LineBlocked { get; set; }
    public bool AeAlarm { get; set; }
    public int? WeightG { get; set; }
    public int? DropsPerMin { get; set; }
    public int? TargetFlowMlH { get; set; }
    public int? TargetDropsPerMin { get; set; }
    public bool TareInProgress { get; set; }
    public bool TareJustCompleted { get; set; }
    public bool HrBaselineJustCompleted { get; set; }
    public int? HrBaselineSecondsRemaining { get; set; }
    public int? HrBaselineBpm { get; set; }

    /// <summary>
    /// Ket qua AI HR/SpO2 Decision Tree 20 mau, du bao 5 giay tren chip.
    /// TsTrend: 0 = on dinh, 1 = nhip tim dang tang, 2 = dang giam.
    /// Truong diem tuong thich: firmware moi gui muc 0/100/200.
    /// </summary>
    public bool TsReady { get; set; }
    public bool TsAnomaly { get; set; }
    public bool TsEarlyWarning { get; set; }
    public int? TsTrend { get; set; }
    public int? HrForecast16s { get; set; }
    public int? Spo2Forecast16s { get; set; }
    public int? HrTrendBpmPerMin { get; set; }
    public int? TsAnomalyScoreX100 { get; set; }

    /// <summary>
    /// Xu huong toc do giot - chi dau quan trong nhat voi may truyen dich:
    /// giot cham dan bao hieu tac duong truyen SOM hon la doi ti le giot tut
    /// qua nguong bao dong. DropsTrend: 0 = on dinh, 1 = tang, 2 = giam.
    /// </summary>
    public int? DropsTrend { get; set; }
    public int? DropsTrendDpmPerMin { get; set; }
    public int? DropsForecast16s { get; set; }

    /// <summary>
    /// AI v2. Ba model chay doc lap tren chip, nen thiet bi tra loi duoc cau
    /// hoi ma y ta hoi dau tien: HONG O DAY TRUYEN HAY HONG O BENH NHAN? Hai
    /// su co nay xu tri hoan toan khac nhau, va v1 phat ra cung mot bao dong.
    ///
    /// AlertLevel: 0 binh thuong, 1 duong truyen, 2 benh nhan, 3 ca hai.
    /// null = thiet bi doi cu, khong bao duoc - KHAC voi "moi thu binh thuong".
    /// LineState: 0 ok, 1 sap het, 2 tac day, 3 chay tu do, 4 loi cam bien giot,
    /// 5 het dich. null khi cua so trong luong 60 giay chua day.
    /// </summary>
    public int? AlertLevel { get; set; }
    /// <summary>Canonical ESP32S3 severity: 1 normal, 2 warning, 3 critical.</summary>
    public int? FinalAlertLevel { get; set; }
    public bool LineBranch { get; set; }
    public bool PatientBranch { get; set; }
    public bool DripAnomaly { get; set; }
    public bool VitalsAnomaly { get; set; }
    public int? LineState { get; set; }

    /// <summary>
    /// Latched per-metric hysteresis state for VitalsStatusEvaluator - see the
    /// class comment on <see cref="VitalsStatusEvaluator.MetricHysteresis"/>
    /// for why this has to be the DECISION from last time, not just the raw
    /// previous SpO2/heart rate values. In-memory only, like the AI v2 fields
    /// above: a restart loses it, but the next reading (within a second or two
    /// on a live bed) refreshes it, so nothing is lost that matters.
    /// </summary>
    public VitalsStatusEvaluator.MetricHysteresis Hysteresis { get; set; }
    public int? RemainingMl { get; set; }
    public int? RemainingMin { get; set; }

    /// <summary>Thiết bị đang theo dõi (true) hay đang chờ y tá bấm bắt đầu.</summary>
    public bool Monitoring { get; set; } = true;
    public int? DropTrainingSamples { get; set; }
    public int? VitalsTrainingSamples { get; set; }
    /// <summary>False while the device is collecting 20 drip intervals and 20 HR/SpO2 samples.</summary>
    public bool? AlertsArmed { get; set; }

    /* What the device says it is RUNNING ON, as opposed to what it measured.
     * These close the command loop: a console can show that an instruction
     * actually reached the chip instead of only that the server accepted it. */

    /// <summary>Heart rate actually fed to the AI. Equal to the measured value
    /// in normal use; differs while a vitals test mode is active, and that
    /// difference is the proof the write reached the chip.</summary>
    public int? AiInputHeartRate { get; set; }
    /// <summary>SpO2 actually fed to the AI. See AiInputHeartRate.</summary>
    public int? AiInputSpo2 { get; set; }
    /// <summary>Vitals branch verdict as decided on the chip: 1, 2 or 3.</summary>
    public int? VitalsLevel { get; set; }
    /// <summary>Drip branch verdict as decided on the chip: 1, 2 or 3.</summary>
    public int? ServerDropLevel { get; set; }
    /// <summary>Vitals test mode echoed back: 0 real data, 2 attention band,
    /// 3 alarm band.</summary>
    public int? VitalsTestMode { get; set; }

    /// <summary>SpO2 below 90 or 15% off baseline, from the firmware's alarm bitmap.</summary>
    public bool Spo2Low { get; set; }
    /// <summary>Heart rate outside 45..150 or 15% off baseline, same bitmap.</summary>
    public bool HeartRateAbnormal { get; set; }
    /// <summary>Most recent measured gap between two drops, in ms - the number
    /// the drip level is computed from.</summary>
    public int? DropIntervalMs { get; set; }

    /// <summary>
    /// Con so du bao cua kenh do co doc duoc nhu "du bao" khong. Khi false, no
    /// la "muc binh thuong ky vong" chu khong phai du doan tuong lai - giao dien
    /// phai doi nhan, neu khong bac si se hieu nham hoan toan.
    /// </summary>
    public bool HrForecastTrusted { get; set; } = true;
    public bool DropsForecastTrusted { get; set; } = true;

    /// <summary>
    /// Wall-clock timestamps stamped by THIS server (not the firmware, which
    /// has no wall-clock time - only relative uptime) the moment it observes
    /// the corresponding one-shot "just completed" flag go true. Lets the UI
    /// show "Baseline captured at HH:MM:SS" / "Last tared at HH:MM:SS"
    /// persistently, instead of relying on catching a transient toast.
    /// </summary>
    public DateTime? HrBaselineCapturedAt { get; set; }
    public DateTime? LastTareCompletedAt { get; set; }

    /// <summary>
    /// The last TareEventCount/HrBaselineEventCount value seen from this bed -
    /// internal bookkeeping only (not exposed via BedDto). The firmware's
    /// one-shot completion flags above can be MISSED if the event fires
    /// before Zigbee reporting is configured (the auto-tare at boot is fast
    /// enough to race with network join). These persistent counters can't be
    /// missed: BedTcpIngestionService compares each incoming reading's count
    /// against what's stored here and stamps a fresh timestamp whenever it
    /// differs, regardless of exactly when the underlying event happened.
    /// </summary>
    public int? LastSeenTareEventCount { get; set; }
    public int? LastSeenHrBaselineEventCount { get; set; }

    public string? AlertMessage { get; set; }
    public string? DeviceId { get; set; }
    public DateTime? LastDataAt { get; set; }

    /* Who is in the bed. Kept on the bed rather than in a patients table
     * because a bed holds at most one patient at a time and nothing here needs
     * a patient's history - the moment it does, this moves out. Set by a nurse
     * on admission and cleared on discharge; null means the bed is empty. */
    public string? PatientName { get; set; }
    public string? PatientCode { get; set; }
    public DateTime? AdmittedAt { get; set; }
}
