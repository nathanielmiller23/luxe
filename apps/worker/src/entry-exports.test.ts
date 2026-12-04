import { describe, expect, it } from "vitest";
import * as entry from "./index";

describe("worker entry module", () => {
  // workerd treats every export of the main module as an entrypoint and refuses to start if one
  // isn't a handler or a class (a constant broke `wrangler dev` once).
  it("exports only the fetch handler and the Durable Object classes", () => {
    expect(Object.keys(entry).sort()).toEqual(["DirectoryDurableObject", "RoomDurableObject", "default"]);
  });
});
