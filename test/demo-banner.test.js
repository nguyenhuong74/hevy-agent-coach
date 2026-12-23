import { test } from 'node:test';
import assert from 'node:assert/strict';
import { server } from '../server.js';

const LABEL =
  'Sample data — demo mode · Connect Hevy to analyse your own training';

test('demo banner: shown only for sample data while not connected, above stats', async () => {
  await new Promise((resolve) => server.listen(0, resolve));
  try {
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}`;

    // The state the banner guards: not connected, analysis is sample data.
    const status = await (await fetch(`${base}/api/status`)).json();
    assert.equal(status.connected, false);
    const demo = await (await fetch(`${base}/api/demo-analysis`)).json();
    assert.equal(demo.source, 'sample');

    const html = await (await fetch(`${base}/`)).text();

    // Exact label, exactly once (no duplicate shorter badge).
    assert.equal(html.split(LABEL).length - 1, 1);
    assert.doesNotMatch(html, /badge sample/);

    // Banner exists only in the not-connected + sample branch, so it
    // disappears as soon as Hevy is connected (source becomes 'hevy').
    assert.match(
      html,
      /const demoBanner = !status\.connected && d\.source === 'sample'\s*\?\s*`<div class="demo-banner" role="note">Sample data — demo mode · Connect Hevy to analyse your own training<\/div>`\s*:\s*'';/,
    );

    // Rendered immediately before the stats card.
    const bannerAt = html.indexOf('${demoBanner}');
    const statsAt = html.indexOf('workouts analysed');
    assert.ok(bannerAt !== -1 && statsAt !== -1);
    assert.ok(bannerAt < statsAt, 'banner renders above the stats card');
  } finally {
    server.close();
  }
});
