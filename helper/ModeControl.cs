// A launch is a lease. Only its current callback can change displayed mode or contribute a frame.
internal sealed class ModeControl : IDisposable
{
    private readonly object gate = new();
    private readonly HelperConfig config;
    private readonly Func<Action<MetricsPayload>, CancellationToken, Task> launch;
    private CancellationTokenSource? lease;
    private EnhancedCollectorStatus status;
    private MetricsPayload? active;
    private bool disposed;
    public bool IsCollector { get; }
    public EnhancedCollectorStatus Status { get { lock (gate) return status; } }
    public EnhancedModeSnapshot Snapshot
    {
        get
        {
            lock (gate) return new(lease != null, status.Status, status.Live ? "etw" : "standard", status.Error);
        }
    }

    public ModeControl(HelperConfig config, HelperRunMode mode,
        Func<Action<MetricsPayload>, CancellationToken, Task>? launch = null)
    {
        this.config = config;
        IsCollector = mode.IsCollector;
        status = IsCollector ? EnhancedCollectorStatus.Unavailable("collector mode")
            : EnhancedCollectorStatus.Off(config.Port);
        this.launch = launch ?? new CollectorProcess(config).RunAsync;
    }

    public EnhancedCollectorStatus Start()
    {
        lock (gate)
        {
            if (disposed || IsCollector || lease != null) return status;
            if (config.EnhancedPort == config.Port)
                return status = EnhancedCollectorStatus.Failed(config.Port, "Choose a distinct enhancedPort.");
            var owner = lease = new CancellationTokenSource();
            status = EnhancedCollectorStatus.Starting(config.Port);
            _ = Task.Run(() => SuperviseAsync(owner));
            return status;
        }
    }

    private async Task SuperviseAsync(CancellationTokenSource owner)
    {
        string reason = "Collector disconnected.";
        try
        {
            owner.Token.ThrowIfCancellationRequested();
            await launch(frame =>
            {
                lock (gate)
                {
                    if (lease != owner || frame.DataSource != "etw") return;
                    active = frame;
                    status = EnhancedCollectorStatus.Running(config.Port);
                }
            }, owner.Token);
        }
        catch (Exception ex) { reason = ex.GetBaseException().Message; }
        finally
        {
            lock (gate)
            {
                if (lease == owner)
                {
                    active = null;
                    lease = null;
                    status = EnhancedCollectorStatus.Failed(config.Port, reason);
                }
                owner.Dispose();
            }
        }
    }

    public MetricsPayload Select(MetricsPayload standard)
    {
        lock (gate)
        {
            var frame = active ?? standard;
            return frame with { Enhanced = Snapshot, DataSource = active == null ? "standard" : "etw" };
        }
    }

    public EnhancedCollectorStatus Stop()
    {
        lock (gate)
        {
            if (IsCollector) return status;
            var old = lease;
            lease = null;
            active = null;
            status = EnhancedCollectorStatus.Off(config.Port);
            old?.Cancel();
            return status;
        }
    }

    public void Dispose()
    {
        lock (gate)
        {
            disposed = true;
            Stop();
        }
    }
}
