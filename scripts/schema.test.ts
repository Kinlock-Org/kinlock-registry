import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { canonicalize, metaHash, prettyCanonical, validateRegistry } from "./registry.js";

/**
 * `display_name` and `city` accept any UTF-8 script, while `slug` stays lowercase
 * ASCII (AGENTS.md §8.4, hard rule 11, roadmap M1-40, issue #46). These run the
 * real validator on a throwaway tree, so a schema edit that rejected accented
 * names, or let an accented slug through, fails here.
 */

const DEFAULT_ADDR = "GCLMHF7LAR34TSELDNEREYPTNE4K7MMESPS62WXE7ZDLPWIJUF3MC5QM";
const COUNTRIES = ["ES", "PT", "VN"];

let root: string;

const write = (path: string, value: object) => {
  const file = join(root, path);
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, prettyCanonical(value as never));
};

const setupTree = () => {
  write("tree/supported-countries.json", { countries: COUNTRIES });
  write("tree/attesters/kinlock-testnet-attester-1.json", {
    handle: "kinlock-testnet-attester-1",
    display_name: "Kinlock testnet attester",
    address: DEFAULT_ADDR,
    countries: COUNTRIES,
  });
};

const errorsFor = () => validateRegistry([join(root, "tree")]).errors.join("\n");

const fixture = (name: string) =>
  JSON.parse(readFileSync(`fixtures/boundary/valid/${name}`, "utf8")) as Record<string, string>;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "kinlock-schema-test-"));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("unicode names and ASCII slugs", () => {
  it.each([
    ["spanish-accented.json", "es"],
    ["portuguese-accented.json", "pt"],
    ["vietnamese-diacritics.json", "vn"],
  ])("accepts %s and keeps its canonical hash stable", (name, dir) => {
    setupTree();
    const content = fixture(name);
    const displayName = content.display_name ?? "";
    const nonAscii = [...displayName].some((c) => (c.codePointAt(0) ?? 0) > 0x7f);
    expect(nonAscii).toBe(true);
    write(`tree/payees/${dir}/${content.slug}.json`, content);
    expect(errorsFor()).toBe("");

    const expected = createHash("sha256").update(canonicalize(content), "utf8").digest("hex");
    expect(metaHash(content)).toBe(expected);
  });

  it("accepts decomposed combining marks in display_name and city", () => {
    setupTree();
    // "Nuestra Senora" with the tilde as a separate combining character (U+0303),
    // which is a different byte sequence from the precomposed ñ (U+00F1) in the fixture.
    const content = fixture("spanish-accented.json");
    content.display_name = "Colegio Nuestra Sen\u0303ora del Pilar";
    content.city = "Sevilla";
    content.slug = "es-combining-marks";
    write(`tree/payees/es/${content.slug}.json`, content);
    expect(errorsFor()).toBe("");
  });

  it("still rejects an accented slug", () => {
    setupTree();
    const content = fixture("spanish-accented.json");
    content.slug = "es-espa\u00f1ol";
    write(`tree/payees/es/${content.slug}.json`, content);
    expect(errorsFor()).toMatch(/data\/slug must match pattern/);
  });

  it("still rejects an uppercase slug", () => {
    setupTree();
    const content = fixture("spanish-accented.json");
    content.slug = "ES-Spanish-Accented";
    write(`tree/payees/es/${content.slug}.json`, content);
    expect(errorsFor()).toMatch(/data\/slug must match pattern/);
  });
});
