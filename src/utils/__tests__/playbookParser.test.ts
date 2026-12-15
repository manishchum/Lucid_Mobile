import {
  parseHtmlContent,
  resolveMediaSource,
  rewriteSupabaseSignedUrlsToPublic,
} from "../playbookParser";

describe("playbookParser", () => {
  test("rewrites Supabase signed URLs to public URLs", () => {
    const signed =
      "https://xyzproj.supabase.co/storage/v1/object/sign/module-media/img.png?token=abc123";
    expect(rewriteSupabaseSignedUrlsToPublic(signed)).toBe(
      "https://xyzproj.supabase.co/storage/v1/object/public/module-media/img.png",
    );
  });

  test("resolves direct, YouTube, and Google Drive video sources", () => {
    expect(
      resolveMediaSource("https://cdn.example.com/clip.mp4", "video"),
    ).toEqual({
      kind: "direct",
      url: "https://cdn.example.com/clip.mp4",
    });

    expect(
      resolveMediaSource("https://www.youtube.com/watch?v=dQw4w9WgXcQ", "video"),
    ).toEqual({
      kind: "youtube",
      url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      embedUrl: "https://www.youtube.com/embed/dQw4w9WgXcQ?playsinline=1&rel=0",
    });

    expect(
      resolveMediaSource(
        "https://drive.google.com/file/d/1AbCDefGhIjK/view?usp=sharing",
        "video",
      ),
    ).toEqual({
      kind: "google-drive",
      url: "https://drive.google.com/file/d/1AbCDefGhIjK/view?usp=sharing",
      embedUrl: "https://drive.google.com/file/d/1AbCDefGhIjK/preview",
    });
  });

  test("preserves exact HTML order, plain <img> tags, and multiple tables", () => {
    const html = `
      <section class="module-section">
        <h2>Section 1: History</h2>
        <h3>Concept Overview</h3>
        <p>Intro paragraph.</p>
        <figure class="module-media-embed" data-media-type="image" data-media-src="https://xyz.supabase.co/storage/v1/object/sign/bucket/a.png?token=old" data-media-title="Diagram A">
          <figcaption>Diagram A</figcaption>
        </figure>
        <p>Middle paragraph with <img src="https://cdn.example.com/b.jpg" alt="Inline B" /></p>
        <table>
          <thead><tr><th>Metric</th><th>Value</th></tr></thead>
          <tbody><tr><td>Year</td><td>1760</td></tr></tbody>
        </table>
        <table>
          <thead><tr><th>Col 1</th><th>Col 2</th></tr></thead>
          <tbody><tr><td>Foo</td><td>Bar</td></tr></tbody>
        </table>
      </section>
    `;

    const sections = parseHtmlContent(html);
    expect(sections).toHaveLength(1);
    const blocks = sections[0].subHeadings[0].blocks;

    expect(blocks.map((b) => b.type)).toEqual([
      "paragraph",
      "media",
      "media",
      "paragraph",
      "table",
      "table",
    ]);

    if (blocks[1].type === "media") {
      expect(blocks[1].media.src).toBe(
        "https://xyz.supabase.co/storage/v1/object/public/bucket/a.png",
      );
    }
    if (blocks[2].type === "media") {
      expect(blocks[2].media.src).toBe("https://cdn.example.com/b.jpg");
      expect(blocks[2].media.title).toBe("Inline B");
    }
    if (blocks[4].type === "table") {
      expect(blocks[4].table.numericCols).toEqual([false, true]);
    }
  });

  test("ignores numeric media titles and pulls following caption <p> into media card", () => {
    const html = `
      <section class="module-section">
        <h2>Section 2: History</h2>
        <h3>Early Brewing</h3>
        <figure class="module-media-embed" data-media-type="image" data-media-src="https://cdn.example.com/beer.png" data-media-title="34"></figure>
        <p>Visual representations of early brewing history</p>
        <p>Between 9000BC and 7000BC, during the Neolithic Era, the first evidence of brewing appeared.</p>
      </section>
    `;

    const sections = parseHtmlContent(html);
    const blocks = sections[0].subHeadings[0].blocks;

    expect(blocks.map((b) => b.type)).toEqual(["media", "paragraph"]);
    if (blocks[0].type === "media") {
      expect(blocks[0].media.title).toBe(
        "Visual representations of early brewing history",
      );
    }
  });
});
