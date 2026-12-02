import { formatInternationalPhone } from "./internationalPhone";

describe("formatInternationalPhone", () => {
    it("formats parseable international numbers even when they are not valid", () => {
        expect(formatInternationalPhone("+447700900123")).toBe(
            "+44 7700 900123"
        );
    });
});