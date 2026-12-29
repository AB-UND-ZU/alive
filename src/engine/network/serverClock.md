# Estimating server time

A pong gives the last completed update. A command receipt gives the following update. In both cases the phase measures how far the server has progressed toward its next update.

The client records when it sent each probe and when the reply arrived. It keeps the eight most recent usable samples for up to three seconds and uses the shortest round trip to estimate the present. The median offset estimates when the next input will arrive. If a new sample puts the host more than one update behind the previous estimate even after allowing for the full round trip, the client discards the old samples. Replies that took over a second or arrived without a phase cannot set the clock.

For example, the server handles a probe at simulation time 1,020 ms. The client sends a step 100 ms after it sent that probe. With the same outbound delay, the step should reach simulation time 1,120 ms. Estimating the current server time also requires estimating the return delay. The client uses half the round trip for that estimate.

The server checks for a step every 10 ms and schedules it 2 ms later. The client subtracts the typical 7 ms delay when estimating which update will process an input. It allows 9 ms on either side plus the observed variation between recent samples. If there is no recent estimate, the client can still animate and reconcile commands from confirmed frames.
<!-- source-types -->

## Sample

```ts src/engine/network/serverClock.ts
type Sample = { at: number; offset: number; trip: number };
```

## ServerTiming

```ts src/engine/network/serverClock.ts
export type ServerTiming = { time: number; arrival: number; margin: number };
```
