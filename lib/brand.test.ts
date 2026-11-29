import { describe, expect, it } from "vitest";
import { APP_DESCRIPTION, APP_NAME, APP_SHORT_NAME } from "./brand";

describe("brand", () => {
  it("holds exactly the app's names", () => {
    expect(APP_NAME).toBe("Viraj Agro Products");
    expect(APP_SHORT_NAME).toBe("Viraj Agro");
    expect(APP_DESCRIPTION).toBe("Sales, stock and warranty for Viraj Agro Products");
  });
});
