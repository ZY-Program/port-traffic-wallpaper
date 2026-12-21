using System.Net;
using System.Text.Json;

if (args.Contains("--self-test-etw-normalization", StringComparer.OrdinalIgnoreCase))
{
    EtwNormalizationSelfTest.Run();
    Console.WriteLine("PASS | ETW normalization");
    return;
}

var config = HelperConfig.Load().WithOverrides(args);
var mode = HelperRunMode.FromArgs(args, config);
var builder = WebApplication.CreateSlimBuilder();
builder.Logging.SetMinimumLevel(LogLevel.Warning);
builder.WebHost.ConfigureKestrel(server => server.Listen(IPAddress.Loopback, mode.Port));
var resolver = new AdapterResolver(config.AdapterId);
var feed = new Feed();
var controls = new ModeControl(config, mode);
builder.Services.AddSingleton(controls);
builder.Services.AddHostedService(sp => new SamplingLoop(config, resolver, feed, controls, args,
    sp.GetRequiredService<IHostApplicationLifetime>()));

await using var app = builder.Build();
app.UseWebSockets();
app.Use(async (context, next) =>
{
    var request = context.Request;
    var origin = request.Headers.Origin.ToString();
    var host = request.Host.Host;
    if (!(host == "127.0.0.1" || host.Equals("localhost", StringComparison.OrdinalIgnoreCase))
        || !LocalOrigin.Allows(origin))
    {
        context.Response.StatusCode = 403;
        return;
    }
    if (origin.Length > 0)
    {
        context.Response.Headers.AccessControlAllowOrigin = origin;
        context.Response.Headers.Vary = "Origin";
    }
    if (HttpMethods.IsOptions(request.Method))
    {
        context.Response.Headers.AccessControlAllowMethods = "GET, POST, OPTIONS";
        context.Response.Headers.AccessControlAllowHeaders = "Content-Type";
        context.Response.StatusCode = 204;
        return;
    }
    await next();
});
IResult Json(object data) => Results.Json(data, JsonDefaults.Options);
app.MapGet("/", () => Json(new
{
    service = "Netstat Helper", websocket = "/metrics", adapters = "/adapters",
    enhanced = controls.Status, latest = feed.Latest,
}));
app.MapGet("/adapters", () => Json(resolver.ListAdapters()));
app.MapGet("/enhanced/status", () => Json(controls.Status));
app.MapPost("/enhanced/start", () => Json(controls.Start()));
app.MapPost("/enhanced/stop", () => Json(controls.Stop()));
app.MapGet("/metrics", (HttpContext ctx) => feed.StreamAsync(ctx, app.Lifetime.ApplicationStopping));
if (mode.IsCollector)
{
    app.MapPost("/shutdown", (HttpContext ctx) =>
    {
        ctx.Response.OnCompleted(() => { app.Lifetime.StopApplication(); return Task.CompletedTask; });
        return Json(new { ok = true });
    });
}

app.Lifetime.ApplicationStarted.Register(() =>
    Console.WriteLine($"Listening on ws://127.0.0.1:{mode.Port}/metrics ({config.SampleIntervalMs} ms)"));
try
{
    await app.RunAsync();
}
catch (IOException e)
{
    Console.Error.WriteLine($"Cannot bind the local helper on port {mode.Port}: {e.Message}");
    Environment.ExitCode = 1;
}
finally { controls.Dispose(); }

internal static class LocalOrigin
{
    public static bool Allows(string origin) => origin is "" or "null" or "file://" ||
        Uri.TryCreate(origin, UriKind.Absolute, out var site) && site.IsLoopback &&
        site.Scheme is "http" or "https" && site.UserInfo == "";
}
