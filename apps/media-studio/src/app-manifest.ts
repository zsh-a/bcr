import { definition } from "./app-definition";
import { AudioWaveform } from "lucide-react";
import type { AppManifest } from "@bcr/shell-contract";

export const manifest = {
  ...definition,
  icon: AudioWaveform,
  load: () => import("./App"),
  validateSearch: (search) => ({
    cite: search["cite"],
    source: typeof search["source"] === "string" ? search["source"] : undefined,
    time: typeof search["time"] === "number" ? search["time"] : undefined,
  }),
} as const satisfies AppManifest;
