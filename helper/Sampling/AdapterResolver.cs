using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Runtime.InteropServices;

// Keep policy independent of NetworkInterface so fallbacks can be checked without modifying Windows routes.
internal static class AdapterPolicy
{
    private static readonly string[] VirtualMarkers =
        ["virtual", "vmware", "hyper-v", "virtualbox", "loopback", "tap", "vpn", "wintun", "bluetooth"];

    public static bool Preferred(NetworkInterfaceType type, string name, string description) =>
        type is NetworkInterfaceType.Ethernet or NetworkInterfaceType.Wireless80211 &&
        !VirtualMarkers.Any(marker => name.Contains(marker, StringComparison.OrdinalIgnoreCase)
            || description.Contains(marker, StringComparison.OrdinalIgnoreCase));

    public static AdapterInfo? Select(IReadOnlyList<AdapterInfo> candidates, string? configuredId)
    {
        if (!string.IsNullOrWhiteSpace(configuredId))
        {
            bool Matches(string field) => field.Equals(configuredId, StringComparison.OrdinalIgnoreCase);
            var pinned = candidates.FirstOrDefault(a =>
                Matches(a.AdapterId) || Matches(a.Name) || Matches(a.Description));
            if (pinned != null) return pinned;
        }

        var preferred = candidates.Where(a => a.IsPreferred)
            .OrderByDescending(a => a.IsPrimary)
            .ThenByDescending(a => a.HasDefaultGateway)
            .ThenByDescending(a => a.LinkSpeedMbps)
            .FirstOrDefault();

        if (preferred != null) return preferred with { IsPrimary = true };
        var fallback = candidates.FirstOrDefault(a =>
            a.Status == "Up" && a.Type is not ("Loopback" or "Tunnel"));
        return fallback is null ? null : fallback with { IsPrimary = false };
    }
}

internal sealed class AdapterResolver(string? configuredId)
{
    public AdapterSelection? Resolve()
    {
        var adapters = NetworkInterface.GetAllNetworkInterfaces();
        var selected = AdapterPolicy.Select(Describe(adapters), configuredId);
        return selected == null ? null : new(adapters.First(a => a.Id == selected.AdapterId), selected.IsPrimary);
    }

    public IReadOnlyList<AdapterInfo> ListAdapters() =>
        Describe(NetworkInterface.GetAllNetworkInterfaces())
            .Where(a => a.Type != "Loopback")
            .OrderByDescending(a => a.IsPrimary)
            .ThenByDescending(a => a.IsPreferred)
            .ThenBy(a => a.Name, StringComparer.OrdinalIgnoreCase)
            .ToArray();

    private static AdapterInfo[] Describe(NetworkInterface[] adapters)
    {
        var primary = PrimaryIndex();
        return adapters.Select(adapter =>
        {
            var gateway = false;
            int? index = null;
            try
            {
                var properties = adapter.GetIPProperties();
                gateway = properties.GatewayAddresses.Any(g =>
                    g.Address.AddressFamily == AddressFamily.InterNetwork && !g.Address.Equals(IPAddress.Any));
                if (adapter.Supports(NetworkInterfaceComponent.IPv4))
                    index = properties.GetIPv4Properties()?.Index;
            }
            catch (NetworkInformationException) { /* Interface removed while enumerating. */ }

            var preferred = adapter.OperationalStatus == OperationalStatus.Up &&
                AdapterPolicy.Preferred(adapter.NetworkInterfaceType, adapter.Name, adapter.Description);
            return new AdapterInfo(adapter.Id, adapter.Name, adapter.Description,
                adapter.NetworkInterfaceType.ToString(), adapter.OperationalStatus.ToString(),
                Math.Max(0, adapter.Speed / 1_000_000), gateway, preferred, primary != null && primary == index);
        }).ToArray();
    }

    // This queries the routing table locally. It sends no traffic.
    private static int? PrimaryIndex()
    {
        if (!OperatingSystem.IsWindows()) return null;
        foreach (var target in new[] { "1.1.1.1", "8.8.8.8" })
            if (GetBestInterface(BitConverter.ToUInt32(IPAddress.Parse(target).GetAddressBytes()), out var index) == 0)
                return (int)index;
        return null;
    }

    [DllImport("iphlpapi.dll")]
    private static extern int GetBestInterface(uint destinationAddress, out uint bestInterfaceIndex);
}
