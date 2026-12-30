import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fakeServer, status } from "../test/fakeServer";
import { listenForEvents } from "./events";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

function listen() {
  const server = fakeServer();
  const receive = vi.fn();
  const connection = vi.fn();
  const stop = listenForEvents(receive, connection);
  return { server, receive, connection, stop };
}

it("reports opening the events endpoint and passes complete messages on either side of broken JSON", () => {
  const { server, connection, receive, stop } = listen();
  expect(server.stream.url).toBe("/api/events");
  expect(connection).not.toHaveBeenCalled();
  server.stream.open();
  expect(connection).toHaveBeenCalledExactlyOnceWith(true);
  const started = { event: "poll_started" };
  const finished = { event: "poll_completed", status: status(), changed_skus: ["1695B"] };
  server.stream.send(started);
  server.stream.send('{"event":');
  server.stream.send(finished);
  expect(receive.mock.calls).toEqual([[started], [finished]]);
  stop();
});

it("closes the failed connection and reopens after exactly five seconds", () => {
  const { server, connection, receive, stop } = listen();
  server.stream.open();
  server.stream.fail();
  expect(server.stream.closed).toBe(true);
  expect(connection.mock.calls).toEqual([[true], [false]]);
  vi.advanceTimersByTime(4999);
  expect(server.streams).toHaveLength(1);
  vi.advanceTimersByTime(1);
  expect(server.streams).toHaveLength(2);
  expect(server.stream.url).toBe("/api/events");
  server.stream.open();
  expect(connection.mock.calls).toEqual([[true], [false], [true]]);
  server.stream.send({ event: "poll_started" });
  expect(receive).toHaveBeenCalledExactlyOnceWith({ event: "poll_started" });
  stop();
});

it("cancels a scheduled reconnect when stopped", () => {
  const { server, stop } = listen();
  server.stream.fail();
  vi.advanceTimersByTime(3000);
  stop();
  vi.advanceTimersByTime(60000);
  expect(server.streams).toHaveLength(1);
});

it("closes an active stream for good", () => {
  const { server, receive, stop } = listen();
  server.stream.open();
  stop();
  expect(server.stream.closed).toBe(true);
  server.stream.send({ event: "poll_completed" });
  vi.advanceTimersByTime(10000);
  expect(server.streams).toHaveLength(1);
  expect(receive).not.toHaveBeenCalled();
});
