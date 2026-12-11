import { describe, it, expect } from "vitest";
import { clickUpFolderUrl, clickUpListUrl, isClickUpId, resolveClickUpModuleLink } from "../clickupLinks";

const WORKSPACE = "9011000000";
const FOLDER = "90110000001";
const LIST = "901100000002";

const verified = { workspace_id: WORKSPACE, folder_id: FOLDER, mapping_state: "verified" };
const input = { clientName: "Demo Construction Co", moduleLabel: "SEO Workbook" };

describe("isClickUpId", () => {
  it.each(["1", "9011000000", "000123"])("accepts digits only: %s", (id) => {
    expect(isClickUpId(id)).toBe(true);
  });

  it.each([
    "",
    " 123",
    "123 ",
    "12a",
    "-12",
    "1.5",
    "12/34",
    "../1",
    "1?x=1",
    "1#a",
    "１２３",
    "1\n2",
    "1".repeat(33),
    null,
    undefined,
    123,
  ])("rejects anything else: %j", (id) => {
    expect(isClickUpId(id)).toBe(false);
  });
});

describe("clickUpListUrl and clickUpFolderUrl", () => {
  it("build the two documented URL shapes from ids", () => {
    expect(clickUpListUrl(WORKSPACE, LIST)).toBe(`https://app.clickup.com/${WORKSPACE}/v/l/li/${LIST}`);
    expect(clickUpFolderUrl(WORKSPACE, FOLDER)).toBe(`https://app.clickup.com/${WORKSPACE}/v/f/${FOLDER}`);
  });

  it("give nothing when either id is not digits only", () => {
    expect(clickUpListUrl("evil.example/x", LIST)).toBeNull();
    expect(clickUpListUrl(WORKSPACE, "1/../../t/abc")).toBeNull();
    expect(clickUpListUrl(WORKSPACE, null)).toBeNull();
    expect(clickUpFolderUrl(null, FOLDER)).toBeNull();
    expect(clickUpFolderUrl(WORKSPACE, "javascript:alert(1)")).toBeNull();
  });
});

describe("resolveClickUpModuleLink", () => {
  it("prefers the module's own list for this client", () => {
    expect(resolveClickUpModuleLink({ ...input, mapping: verified, list: { list_id: LIST } })).toEqual({
      kind: "list",
      url: `https://app.clickup.com/${WORKSPACE}/v/l/li/${LIST}`,
      label: "Open Demo Construction Co SEO Workbook list in ClickUp",
    });
  });

  it("falls back to the client's folder when the module has no list", () => {
    expect(resolveClickUpModuleLink({ ...input, mapping: verified, list: null })).toEqual({
      kind: "folder",
      url: `https://app.clickup.com/${WORKSPACE}/v/f/${FOLDER}`,
      label: "Open Demo Construction Co folder in ClickUp",
    });
  });

  it("falls back to the folder when the list id is not digits only", () => {
    const link = resolveClickUpModuleLink({ ...input, mapping: verified, list: { list_id: "abc" } });
    expect(link.kind).toBe("folder");
  });

  it("gives no link without a mapping, even if a list exists", () => {
    expect(resolveClickUpModuleLink({ ...input, mapping: null, list: { list_id: LIST } })).toEqual({
      kind: "none",
      reason: "missing",
    });
  });

  it.each(["unverified", "invalid", ""])("never uses a mapping whose state is %j", (mapping_state) => {
    expect(
      resolveClickUpModuleLink({ ...input, mapping: { ...verified, mapping_state }, list: { list_id: LIST } }),
    ).toEqual({ kind: "none", reason: "unverified" });
  });

  it("gives no link when the verified mapping has no usable workspace id", () => {
    for (const workspace_id of [null, "", "team-1"]) {
      expect(
        resolveClickUpModuleLink({ ...input, mapping: { ...verified, workspace_id }, list: { list_id: LIST } }),
      ).toEqual({ kind: "none", reason: "missing" });
    }
  });

  it("gives no link when there is neither a list nor a folder", () => {
    expect(resolveClickUpModuleLink({ ...input, mapping: { ...verified, folder_id: null }, list: null })).toEqual({
      kind: "none",
      reason: "missing",
    });
  });

  it("still names the link when the client name is not known", () => {
    const link = resolveClickUpModuleLink({ ...input, clientName: " ", mapping: verified, list: { list_id: LIST } });
    expect(link).toMatchObject({ label: "Open this client SEO Workbook list in ClickUp" });
  });
});
