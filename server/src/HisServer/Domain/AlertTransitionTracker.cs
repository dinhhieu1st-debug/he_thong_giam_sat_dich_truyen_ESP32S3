namespace HisServer.Domain;

/// <summary>
/// Decides when a status change warrants a new alert record + push notification.
/// Per product decision: alerts are raised only on a transition into Warning/Critical,
/// not on every tick a bed happens to be non-stable (the old app's behavior, which
/// spammed the alerts table and FCM on every single reading).
/// </summary>
public static class AlertTransitionTracker
{
    public static bool ShouldRaiseAlert(BedStatus previousStatus, BedStatus newStatus)
    {
        if (newStatus != BedStatus.Warning && newStatus != BedStatus.Critical)
        {
            return false;
        }

        // A downgrade (Critical -> Warning) is recovery, not a new incident.
        // Creating another row/push while the same incident is getting better
        // caused alarm spam whenever two branches recovered at different times.
        // Raise only when entering an alarm from Stable/Offline, or when an
        // existing Warning genuinely escalates to Critical.
        return previousStatus is BedStatus.Stable or BedStatus.Offline
            || (previousStatus == BedStatus.Warning && newStatus == BedStatus.Critical);
    }
}
