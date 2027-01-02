import { writeSlot } from "./database";
import { traverse, SaveSegment } from "../../engine/saveGraph";
import type { SaveSummary } from ".";

let traversal: ReturnType<typeof traverse>;
let request: { summary: SaveSummary; expected?: string; segment: SaveSegment };
const send = (value: object) => globalThis.postMessage(value);

globalThis.onmessage = async ({ data }) => {
  try {
    if (data.segment) {
      request = data;
      traversal = traverse(request.segment.headers);
      request.segment.pages = traversal.pages;
    } else if (data.rows) traversal.receive(data);
    else {
      const { summary, expected, segment } = request;
      const key = await writeSlot(summary, expected, segment);
      send({ key });
      return;
    }
    send({ pull: traversal.pull() });
  } catch (error) {
    send({ error: String(error) });
  }
};
