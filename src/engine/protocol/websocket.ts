import type { Channel, ReplyChannel } from ".";

export const webSocketChannel = (socket: WebSocket): Channel => ({
  get open() { return socket.readyState === 1; },
  get bufferedAmount() { return socket.bufferedAmount; },
  listen(receiver) {
    socket.onopen = () => receiver.open();
    socket.onmessage = event => receiver.message(event.data);
    socket.onclose = event => receiver.close(event.code);
    socket.onerror = () => receiver.error();
  },
  send: data => socket.send(data),
  close: code => socket.close(code),
});

type ServerSocket = {
  readyState: number;
  bufferedAmount: number;
  send(data: string, options: { compress: boolean }, done: (error?: Error) => void): void;
  close(code: number, reason: string): void;
  terminate(): void;
};

export const webSocketReplies = (socket: ServerSocket): ReplyChannel => ({
  get open() { return socket.readyState === 1; },
  get bufferedAmount() { return socket.bufferedAmount; },
  send(data, compress, done) {
    socket.send(data, { compress }, error => {
      if (error) socket.terminate();
      done(error);
    });
  },
  close: (code, reason) => socket.close(code, reason),
});
