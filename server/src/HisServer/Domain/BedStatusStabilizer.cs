using System.Collections.Concurrent;
using HisServer.Models;

namespace HisServer.Domain;

/// <summary>
/// Confirms a status change over multiple telemetry frames before exposing it
/// to staff or writing it to alert history. This removes one-frame warnings
/// caused by contact noise while retaining a faster path for dangerous,
/// physiologically valid measurements.
/// </summary>
public sealed class BedStatusStabilizer
{
    private sealed class ConfirmationState
    {
        public object SyncRoot { get; } = new();
        public BedStatus? Candidate { get; set; }
        public DateTime CandidateSince { get; set; }
        public int ConsecutiveSamples { get; set; }
        public DateTime LastReadingAt { get; set; }
    }

    private readonly ConcurrentDictionary<string, ConfirmationState> states =
        new(StringComparer.OrdinalIgnoreCase);

    public BedStatus Confirm(
        string bedId,
        BedStatus accepted,
        BedStatus observed,
        BedReading reading)
    {
        if (!reading.Monitoring)
        {
            states.TryRemove(bedId, out _);
            return BedStatus.Stable;
        }

        // A newly connected bed may become visible immediately. Alarm states
        // still have to pass the normal confirmation rules below.
        if (accepted == BedStatus.Offline && observed == BedStatus.Stable)
        {
            states.TryRemove(bedId, out _);
            return BedStatus.Stable;
        }

        var state = states.GetOrAdd(bedId, _ => new ConfirmationState());
        lock (state.SyncRoot)
        {
            // A long telemetry gap starts a new confirmation sequence. Without
            // this, a candidate left before a disconnect could be accepted as
            // soon as the device reconnects, despite having no continuous data.
            if (state.LastReadingAt != default
                && reading.ReceivedAt - state.LastReadingAt > TimeSpan.FromSeconds(5))
            {
                Reset(state);
            }
            state.LastReadingAt = reading.ReceivedAt;

            if (observed == accepted)
            {
                Reset(state);
                return accepted;
            }

            if (state.Candidate != observed)
            {
                state.Candidate = observed;
                state.CandidateSince = reading.ReceivedAt;
                state.ConsecutiveSamples = 1;
                var firstRequirements = Requirements(accepted, observed, reading);
                if (firstRequirements.Duration == TimeSpan.Zero
                    && firstRequirements.Samples <= 1)
                {
                    Reset(state);
                    return observed;
                }
                return accepted;
            }

            state.ConsecutiveSamples++;
            var elapsed = reading.ReceivedAt - state.CandidateSince;
            var (minimumDuration, minimumSamples) = Requirements(accepted, observed, reading);
            if (elapsed < minimumDuration || state.ConsecutiveSamples < minimumSamples)
            {
                return accepted;
            }

            Reset(state);
            return observed;
        }
    }

    private static (TimeSpan Duration, int Samples) Requirements(
        BedStatus accepted,
        BedStatus observed,
        BedReading reading)
    {
        if (IsHardVitalsCritical(observed, reading))
        {
            return (TimeSpan.Zero, 1);
        }

        // Recovery and severity downgrades deliberately take longer: a sensor
        // must remain healthy instead of clearing an alarm for one good frame.
        if (observed == BedStatus.Stable || Severity(observed) < Severity(accepted))
        {
            return (TimeSpan.FromSeconds(3), 4);
        }

        return observed switch
        {
            BedStatus.Critical => (TimeSpan.FromMilliseconds(500), 2),
            BedStatus.Warning => (TimeSpan.FromMilliseconds(500), 2),
            BedStatus.Offline => (TimeSpan.Zero, 1),
            _ => (TimeSpan.FromSeconds(3), 4)
        };
    }

    private static bool IsHardVitalsCritical(BedStatus observed, BedReading reading)
    {
        if (observed != BedStatus.Critical
            || reading.HeartRateSignal != true
            || reading.Spo2Signal != true)
        {
            return false;
        }

        return reading.HeartRate is < 40 or > 160 || reading.Spo2 is < 85;
    }

    private static int Severity(BedStatus status) => status switch
    {
        BedStatus.Offline => -1,
        BedStatus.Stable => 0,
        BedStatus.Warning => 1,
        BedStatus.Critical => 2,
        _ => 0
    };

    private static void Reset(ConfirmationState state)
    {
        state.Candidate = null;
        state.ConsecutiveSamples = 0;
        state.CandidateSince = default;
    }
}
