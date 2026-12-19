import { parseShareToken } from "../deepLinks";

const TOKEN = "aB3_dE-fGhIjKlMnOpQrStUvWxYz0123456789abcde";

describe("parseShareToken", () => {
  it("parses tenant https links", () => {
    expect(parseShareToken(`https://acme.workfloww.ai/content-library/share/${TOKEN}`)).toBe(TOKEN);
    expect(parseShareToken(`https://lucid.workfloww.ai/content-library/share/${TOKEN}?x=1#y`)).toBe(TOKEN);
  });

  it("parses custom scheme links", () => {
    expect(parseShareToken(`lucidx://content-library/share/${TOKEN}`)).toBe(TOKEN);
    expect(parseShareToken(`lucidx://share/${TOKEN}`)).toBe(TOKEN);
  });

  it("rejects other URLs, http, bad or short tokens", () => {
    expect(parseShareToken(null)).toBeNull();
    expect(parseShareToken("https://acme.workfloww.ai/employee/welcome")).toBeNull();
    expect(parseShareToken(`http://acme.workfloww.ai/content-library/share/${TOKEN}`)).toBeNull();
    expect(parseShareToken("https://acme.workfloww.ai/content-library/share/short")).toBeNull();
    expect(parseShareToken(`https://acme.workfloww.ai/content-library/share/${TOKEN}%2F..`)).toBeNull();
    expect(parseShareToken(`otherscheme://share/${TOKEN}`)).toBeNull();
  });
});
