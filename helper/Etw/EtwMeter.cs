using System.Diagnostics;
using System.Net;
using System.Net.NetworkInformation;

// Only the opt-in collector creates a session. The ordinary helper can run the
// normalization tests or display standard samples without opening one.
internal sealed class EtwMeter : IDisposable
{
    private readonly object gate = new();
    private readonly FlowWindow window = new(ProcessName);
    private readonly Func<FlowWindow, IEventPump> open;
    private IEventPump? pump;
    private Task? worker;
    private CancellationTokenRegistration registration;
    private bool disposed;

    public EtwMeter() : this(window => new NetworkPump(window)) { }

    internal EtwMeter(Func<FlowWindow, IEventPump> open) => this.open = open;

    public void Start(CancellationToken token)
    {
        lock (gate)
        {
            ObjectDisposedException.ThrowIf(disposed, this);
            if (pump != null) throw new InvalidOperationException("ETW already started.");
            token.ThrowIfCancellationRequested();
            try
            {
                pump = open(window);
                worker = Task.Run(pump.Process);
                registration = token.Register(Dispose);
                token.ThrowIfCancellationRequested();
            }
            catch
            {
                Dispose();
                throw;
            }
        }
    }

    public MetricsPayload Enrich(MetricsPayload standard, double seconds)
    {
        lock (gate)
        {
            ObjectDisposedException.ThrowIf(disposed, this);
            if (worker == null) throw new InvalidOperationException("ETW not started.");
            if (worker.IsCompleted)
            {
                var error = worker.Exception?.GetBaseException();
                Dispose();
                throw new InvalidOperationException("ETW event processing stopped.", error);
            }
        }

        if (standard.Status != "online")
            return window.Collect(standard, new HashSet<IPAddress>(), seconds, Environment.TickCount64);

        // The selected adapter can disappear between reading counters and this call.
        // In that case drain the window without attributing another adapter's traffic.
        try
        {
            var adapter = NetworkInterface.GetAllNetworkInterfaces().FirstOrDefault(
                item => string.Equals(item.Id, standard.AdapterId, StringComparison.OrdinalIgnoreCase));
            if (adapter != null)
            {
                var local = adapter.GetIPProperties().UnicastAddresses
                    .Select(item => item.Address).Where(ip => !IPAddress.IsLoopback(ip)).ToHashSet();
                return window.Collect(standard, local, seconds, Environment.TickCount64);
            }
        }
        catch (NetworkInformationException) { }
        return window.Collect(standard with { Status = "offline", RxBps = 0, TxBps = 0 },
            new HashSet<IPAddress>(), seconds, Environment.TickCount64);
    }

    public void Dispose()
    {
        lock (gate)
        {
            if (disposed) return;
            disposed = true;
            registration.Unregister();
            try { pump?.Dispose(); }
            finally
            {
                // Cancellation can interrupt Process(). Observe its result, but
                // never wait indefinitely for the native event loop to return.
                if (worker != null)
                    _ = worker.ContinueWith(t => _ = t.Exception, TaskContinuationOptions.OnlyOnFaulted);
                pump = null;
            }
        }
    }

    private static string ProcessName(int pid)
    {
        if (pid <= 0) return "unknown";
        try
        {
            using var process = Process.GetProcessById(pid);
            return string.IsNullOrWhiteSpace(process.ProcessName) ? "unknown" : process.ProcessName;
        }
        catch (Exception ex) when (ex is ArgumentException or InvalidOperationException or
            System.ComponentModel.Win32Exception or NotSupportedException)
        {
            return "unknown";
        }
    }
}

internal interface IEventPump : IDisposable
{
    void Process();
}
