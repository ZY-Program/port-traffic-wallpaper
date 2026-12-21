internal sealed class ModeControl(HelperConfig config, HelperRunMode mode) : IDisposable
{
    public bool IsCollector => mode.IsCollector;
    public EnhancedCollectorStatus Status => IsCollector ? EnhancedCollectorStatus.Unavailable("collector mode")
        : EnhancedCollectorStatus.Off(config.Port);
    public EnhancedModeSnapshot Snapshot => new(false, Status.Status, "standard", Status.Error);
    public EnhancedCollectorStatus Start() => EnhancedCollectorStatus.Unavailable("Use --collector.");
    public EnhancedCollectorStatus Stop() => Status;
    public void Dispose() { }
}
