import { describe, expect, it } from "vitest";
import fs from "fs";
import path from "path";

const root = path.resolve(__dirname, "..");
const packages = ["subveris-extension", "subveris-extension-edge", "subveris-extension-firefox"];
const readManifest = (dir: string) => JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"));

describe("extension store packages", () => {
  for (const name of packages) {
    const dir = path.join(root, "build-extension-packages", name);
    const manifest = readManifest(dir);

    it(`${name} has no development addresses`, () => {
      expect(JSON.stringify(manifest)).not.toMatch(/localhost|127\.0\.0\.1/);
      expect(manifest.host_permissions).toContain("https://subveris.com/*");
      expect(manifest.content_scripts[0].matches).toContain("https://*.netflix.com/*");
    });

    it(`${name} ships its icons at the declared sizes`, () => {
      const icons = { ...manifest.icons, ...manifest.action.default_icon };
      expect(Object.keys(manifest.icons)).toEqual(["16", "32", "48", "128"]);
      for (const [size, file] of Object.entries(icons)) {
        const png = fs.readFileSync(path.join(dir, file as string));
        expect(png.subarray(1, 4).toString()).toBe("PNG");
        expect(png.readUInt32BE(16)).toBe(Number(size));
        expect(png.readUInt32BE(20)).toBe(Number(size));
      }
    });

    it(`${name} matches the source version`, () => {
      expect(manifest.version).toBe(readManifest(path.join(root, "extension")).version);
    });
  }
});
