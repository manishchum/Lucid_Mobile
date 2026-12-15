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
      "paragraph",
      "media",
      "table",
      "table",
    ]);

    if (blocks[1].type === "media") {
      expect(blocks[1].media.src).toBe(
        "https://xyz.supabase.co/storage/v1/object/public/bucket/a.png",
      );
    }
    if (blocks[3].type === "media") {
      expect(blocks[3].media.src).toBe("https://cdn.example.com/b.jpg");
      expect(blocks[3].media.title).toBe("Inline B");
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

  test("preserves inline formatting, callouts, h4, code blocks, and standalone <audio>", () => {
    const html = `
      <section class="module-section">
        <h2>Section 1: Audio & Formatting</h2>
        <h3>Details</h3>
        <h4>Sub-topic</h4>
        <p>Use <strong>bold</strong>, <em>italic</em>, <code>npm test</code>, and <a href="https://example.com">docs</a>.</p>
        <div class="callout tip"><strong>Tip:</strong> Keep it simple.</div>
        <pre><code>const x = 1;</code></pre>
        <audio controls title="Lesson Clip"><source src="https://cdn.example.com/clip.mp3" /></audio>
        <figure class="module-media-embed" data-media-type="audio" data-media-src="https://drive.google.com/file/d/1DriveAudioId/view" data-media-title="Drive Audio"></figure>
      </section>
    `;

    const sections = parseHtmlContent(html);
    const blocks = sections[0].subHeadings[0].blocks;

    expect(blocks.map((b) => b.type)).toEqual([
      "heading",
      "paragraph",
      "callout",
      "code",
      "media",
      "media",
    ]);

    if (blocks[1].type === "paragraph") {
      expect(blocks[1].runs?.some((r) => r.bold && r.text === "bold")).toBe(true);
      expect(blocks[1].runs?.some((r) => r.italic && r.text === "italic")).toBe(true);
      expect(blocks[1].runs?.some((r) => r.code && r.text === "npm test")).toBe(true);
      expect(
        blocks[1].runs?.some(
          (r) => r.href === "https://example.com" && r.text === "docs",
        ),
      ).toBe(true);
    }

    if (blocks[2].type === "callout") {
      expect(blocks[2].variant).toBe("tip");
    }

    if (blocks[4].type === "media") {
      expect(blocks[4].media.type).toBe("audio");
      expect(blocks[4].media.src).toBe("https://cdn.example.com/clip.mp3");
    }

    expect(
      resolveMediaSource(
        "https://drive.google.com/file/d/1DriveAudioId/view",
        "audio",
      ),
    ).toEqual({
      kind: "google-drive",
      url: "https://drive.google.com/file/d/1DriveAudioId/view",
      embedUrl: "https://drive.google.com/file/d/1DriveAudioId/preview",
    });
  });

  test("parses Markdown content fallback into structured sections and bold runs", () => {
    const md = `Learning Objectives:\n- Understand **fermentation**\n\nSection 1: Basics\n### Core Idea\nBeer uses *malted* barley.`;
    const sections = parseHtmlContent(md);

    expect(sections).toHaveLength(2);
    expect(sections[0].displayLabel).toBe("Overview");
    expect(sections[0].rawBullets).toEqual(["Understand fermentation"]);
    expect(sections[1].displayLabel).toBe("Section 1");
    const para = sections[1].subHeadings[0].blocks[0];
    expect(para.type).toBe("paragraph");
    if (para.type === "paragraph") {
      expect(para.runs?.some((r) => r.italic && r.text === "malted")).toBe(true);
    }
  });

  test("resolves relative media URLs, data URIs, and extensionless audio URLs", () => {
    const html = `
      <section class="module-section">
        <h2>Section 1: Media</h2>
        <h3>Assets</h3>
        <figure class="module-media-embed" data-media-type="image" data-media-src="/api/module-media/proxy?id=1" data-media-title="Relative Image">
          <figcaption>Relative Image</figcaption>
        </figure>
        <img src="data:image/png;base64,iVBORw0KGgo=" alt="Inline Data Image" />
        <figure class="module-media-embed" data-media-type="audio" data-media-src="https://cdn.example.com/stream?id=99" data-media-title="Stream Audio"></figure>
      </section>
    `;

    const sections = parseHtmlContent(html);
    const blocks = sections[0].subHeadings[0].blocks;

    expect(blocks).toHaveLength(3);
    if (blocks[0].type === "media") {
      expect(blocks[0].media.type).toBe("image");
      expect(blocks[0].media.src).toContain("/api/module-media/proxy?id=1");
    }
    if (blocks[1].type === "media") {
      expect(blocks[1].media.type).toBe("image");
      expect(blocks[1].media.src).toBe("data:image/png;base64,iVBORw0KGgo=");
    }
    if (blocks[2].type === "media") {
      expect(blocks[2].media.type).toBe("audio");
      expect(resolveMediaSource(blocks[2].media.src, "audio")).toEqual({
        kind: "direct",
        url: "https://cdn.example.com/stream?id=99",
      });
    }
  });
  test("keeps document order for bare text, <br>, nested wrappers, nested lists and audio in <p>", () => {
    const html = `
      <section class="module-section">
        <h2>Section 2: Mixed</h2>
        <p>Lead paragraph.</p>
        <ul><li>Top</li></ul>
        Loose text before a div<br/>second line
        <div><div><p>Deep <strong>bold</strong> text</p></div></div>
        <p>Listen: <audio controls src="https://cdn.example.com/a.mp3"></audio> afterwards</p>
        <ol>
          <li>One
            <ul><li>Nested a</li><li>Nested b</li></ul>
          </li>
          <li>Two</li>
        </ol>
        <h3>Sub</h3>
        <p>After sub</p>
      </section>
    `;
    const sections = parseHtmlContent(html);
    expect(sections[0].rawBullets).toEqual([]);
    const blocks = sections[0].subHeadings[0].blocks;
    expect(blocks.map((b) => b.type)).toEqual([
      "paragraph",
      "ol",
      "paragraph",
      "paragraph",
      "paragraph",
      "media",
      "paragraph",
      "ol",
    ]);
    const loose = blocks[2];
    if (loose.type === "paragraph") {
      expect(loose.text).toBe("Loose text before a div\nsecond line");
    }
    const audio = blocks[5];
    if (audio.type === "media") expect(audio.media.type).toBe("audio");
    const ol = blocks[7];
    if (ol.type === "ol") {
      expect(ol.items).toEqual(["One", "Nested a", "Nested b", "Two"]);
      expect(ol.itemDepths).toEqual([0, 1, 1, 0]);
      expect(ol.itemNumbers).toEqual([1, 1, 2, 2]);
    }
    expect(sections[0].subHeadings[1].title).toBe("Sub");
  });

  test("splits by headings when there are no <section> wrappers", () => {
    const sections = parseHtmlContent(
      "<p>Intro</p><h2>Alpha</h2><p>A body</p><h2>Beta</h2><p>B body</p>",
    );
    expect(sections.map((s) => s.heading)).toEqual(["Overview", "Alpha", "Beta"]);
  });
  test("merges the activity section into the last module section (web parity)", () => {
    const html = `
      <section class="module-section"><h2>Section 1: A</h2><p>Body</p></section>
      <section class="module-section"><h2>Section 2: B</h2><p>Body 2</p></section>
      <section class="activity"><h2>Learning Activity</h2>
        <figure data-media-type="audio" data-media-src="https://cdn.example.com/a.mp3" data-media-title="Listen"><figcaption>Listen</figcaption></figure>
      </section>
      <section class="module-summary"><h2>Module Summary</h2><p>Done</p></section>
    `;
    const sections = parseHtmlContent(html);
    expect(sections.map((s) => s.displayLabel)).toEqual(["Section 1", "Section 2", "Summary"]);
    const subs = sections[1].subHeadings;
    expect(subs[subs.length - 1].title).toBe("Learning Activity");
    const b = subs[subs.length - 1].blocks[0];
    expect(b.type).toBe("media");
    if (b.type === "media") expect(b.media.type).toBe("audio");
  });
  test("keeps audio and image figures that are nested inside list items", () => {
    const html = `
      <section class="module-section"><h2>Section 1</h2>
        <p>Intro</p>
        <ul>
          <li>First point</li>
          <li>Apply the Four Steps<figure class="module-media-embed" data-media-type="audio" data-media-src="https://cdn.example.com/a.mp3" data-media-title="Intro"><div><audio controls><source src="https://cdn.example.com/a.mp3"></audio></div><figcaption>Intro</figcaption></figure></li>
          <li>Third point<figure data-media-type="image" data-media-src="https://cdn.example.com/p.png" data-media-title="Pic"><figcaption>Pic</figcaption></figure></li>
          <li>Fourth point</li>
        </ul>
      </section>
    `;
    const blocks = parseHtmlContent(html)[0].subHeadings[0].blocks;
    expect(blocks.map((b) => b.type)).toEqual(["paragraph", "ol", "media", "ol", "media", "ol"]);
    const audio = blocks[2];
    if (audio.type === "media") expect(audio.media.type).toBe("audio");
    const first = blocks[1];
    if (first.type === "ol") expect(first.items).toEqual(["First point", "Apply the Four Steps"]);
    const last = blocks[5];
    if (last.type === "ol") expect(last.items).toEqual(["Fourth point"]);
  });
  test("keeps source order inside list items: media before text, text before media", () => {
    const html = `
      <section class="module-section"><h2>Section 1</h2>
        <p>Intro</p>
        <ul>
          <li><figure data-media-type="image" data-media-src="https://cdn.example.com/1.png" data-media-title="One"></figure>Text after image</li>
          <li>Text before image<figure data-media-type="image" data-media-src="https://cdn.example.com/2.png" data-media-title="Two"></figure></li>
        </ul>
      </section>`;
    const blocks = parseHtmlContent(html)[0].subHeadings[0].blocks;
    expect(blocks.map((b) => b.type)).toEqual(["paragraph", "media", "ol", "media"]);
    const list = blocks[2];
    if (list.type === "ol") {
      expect(list.items).toEqual(["Text after image", "Text before image"]);
    }
  });

  test("drops a bare 'Section N' heading when merging the activity section", () => {
    const html = `
      <section class="module-section"><h2>Section 1: A</h2><p>Body</p></section>
      <section class="activity"><h2>Section 5</h2><h3>Learning Activity</h3><p>Do this</p></section>`;
    const subs = parseHtmlContent(html)[0].subHeadings;
    expect(subs.map((s) => s.title)).toEqual(["", "Learning Activity"]);
  });
  test("keeps media that sits inside callouts, table cells and headings", () => {
    const html = `
      <section class="module-section"><h2>Section 1</h2>
        <p>Intro</p>
        <div class="callout tip"><p>Remember this</p><figure data-media-type="image" data-media-src="https://cdn.example.com/c.png" data-media-title="C"></figure></div>
        <table><thead><tr><th>Item</th><th>Pic</th></tr></thead>
          <tbody><tr><td>Kit</td><td><img src="https://cdn.example.com/t.png" alt="T"/></td></tr></tbody></table>
        <h3>Heading <img src="https://cdn.example.com/h.png" alt="H"/></h3>
      </section>`;
    const subs = parseHtmlContent(html)[0].subHeadings;
    const media = subs.flatMap((s) => s.blocks).filter((b) => b.type === "media");
    expect(media).toHaveLength(3);
  });
  test("restructures misnested markup like a browser (figure stuck in a table lands BEFORE it)", () => {
    const html = `
      <section class="module-section"><h2>Section 1</h2>
        <p>Intro</p>
        <table><figure data-media-type="image" data-media-src="https://cdn.example.com/f.png" data-media-title="F"></figure>
          <tbody><tr><td>Cell A</td><td>Cell B</td></tr></tbody></table>
        <p>After table</p>
      </section>`;
    const blocks = parseHtmlContent(html)[0].subHeadings[0].blocks;
    expect(blocks.map((b) => b.type)).toEqual(["paragraph", "media", "table", "paragraph"]);
  });

  test("a broken section cannot swallow the next one (sections are parsed independently)", () => {
    const html = `
      <section class="module-section"><h2>Section 1</h2><p>Open paragraph<table><tr><td>x</td></tr></section>
      <section class="module-section"><h2>Section 2</h2><p>Second</p></section>`;
    const sections = parseHtmlContent(html);
    expect(sections.map((s) => s.displayLabel)).toEqual(["Section 1", "Section 2"]);
  });
});
