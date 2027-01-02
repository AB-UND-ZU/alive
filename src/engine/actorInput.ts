import { Orientation } from "./components/orientable";

export type Motion = { axisSeq: number | null; nativeRef: number; tick: number; result: "moved" | "blocked" | "idle" };
