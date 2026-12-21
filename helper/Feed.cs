using System.Collections.Concurrent;
using System.Net.WebSockets;
using System.Text.Json;
using System.Threading.Channels;

internal sealed class Feed
{
    private readonly ConcurrentDictionary<Channel<byte[]>, byte> clients = new();
    private volatile MetricsPayload? latest;
    public MetricsPayload? Latest => latest;

    // One producer, one pending frame per viewer. A suspended wallpaper must not stall sampling.
    public void Publish(MetricsPayload frame)
    {
        latest = frame;
        if (clients.IsEmpty) return;
        var bytes = JsonSerializer.SerializeToUtf8Bytes(frame, JsonDefaults.Options);
        foreach (var subscriber in clients.Keys) subscriber.Writer.TryWrite(bytes);
    }

    public async Task StreamAsync(HttpContext context, CancellationToken stopping)
    {
        if (!context.WebSockets.IsWebSocketRequest)
        {
            context.Response.StatusCode = 400;
            return;
        }
        using var socket = await context.WebSockets.AcceptWebSocketAsync();
        using var cancel = CancellationTokenSource.CreateLinkedTokenSource(stopping, context.RequestAborted);
        var frames = Channel.CreateBounded<byte[]>(new BoundedChannelOptions(1)
        {
            FullMode = BoundedChannelFullMode.DropOldest, SingleReader = true,
        });
        clients.TryAdd(frames, 0);
        try
        {
            if (Latest is { } first)
                await socket.SendAsync(JsonSerializer.SerializeToUtf8Bytes(first, JsonDefaults.Options),
                    WebSocketMessageType.Text, true, cancel.Token);
            var receive = socket.ReceiveAsync(new ArraySegment<byte>(new byte[1]), cancel.Token);
            var send = SendAsync(socket, frames.Reader, cancel.Token);
            await Task.WhenAny(receive, send);
            cancel.Cancel();
            await Task.WhenAll(receive, send);
        }
        catch (Exception e) when (e is WebSocketException or OperationCanceledException or IOException) { }
        finally
        {
            clients.TryRemove(frames, out _);
            frames.Writer.TryComplete();
        }
    }

    private static async Task SendAsync(WebSocket socket, ChannelReader<byte[]> reader, CancellationToken token)
    {
        await foreach (var frame in reader.ReadAllAsync(token))
            await socket.SendAsync(frame, WebSocketMessageType.Text, true, token);
    }
}
