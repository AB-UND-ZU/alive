import { writeSlot } from "./database";
import type { SaveSegment } from "../../engine/saveGraph";
import type { SaveSummary } from ".";

let request: { summary: SaveSummary; expected?: string; segment: SaveSegment };
const send = (value: object) => globalThis.postMessage(value);

globalThis.onmessage = async ({ data }) => {
  try {
    if (data.segment) request = data;
    else if (data.rows) request.segment.pages.push(data);
    else {
      const { summary, expected, segment } = request;
      const key = await writeSlot(summary, expected, segment);
      send({ key });
      return;
    }
    send({ pull: true });
  } catch (error) {
    send({ error: String(error) });
  }
};
