import { setGenerationTestMode } from "../../engine/utils";
import { setGenerationTouchMode } from "../../renderers/interface/platform";
import { setSaveSummaries, SaveSummary } from "../saves";
import { runGeneration, GenerationRequest } from "./generation";

globalThis.onmessage = ({
  data,
}: MessageEvent<{
  request: GenerationRequest;
  testMode: boolean;
  touch: boolean;
  saves: SaveSummary[];
}>) => {
  setGenerationTestMode(data.testMode);
  setGenerationTouchMode(data.touch);
  setSaveSummaries(data.saves);
  runGeneration(data.request, (message) => globalThis.postMessage(message));
};
