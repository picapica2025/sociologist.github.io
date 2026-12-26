import { test, expect } from '@playwright/test';

const sectionIds = [
  'academic-work', 'research-interests', 'public-writing', 'education',
  'experience', 'skills', 'honors',
];
const pageErrors = new WeakMap();

test.beforeEach(async ({ page }) => {
  const errors = [];
  pageErrors.set(page, errors);
  page.on('pageerror', error => errors.push(error.message));
});

test.afterEach(async ({ page }) => {
  expect(pageErrors.get(page)).toEqual([]);
});

async function expectOpenTitleInView(page, id) {
  const card = page.locator(`#${id}`);
  await expect(page.locator('.profile-card[open]')).toHaveCount(1);
  await expect(card).toHaveAttribute('open', '');
  await expect(card).not.toHaveClass(/is-opening|is-closing/);
  await expect(card.locator('.card-details')).toHaveCSS('opacity', '1');
  await expect.poll(async () => card.locator('.card-title').evaluate(title => {
    const box = title.getBoundingClientRect();
    const nav = document.querySelector('.topbar').getBoundingClientRect();
    return box.top >= nav.bottom - 1 && box.bottom <= innerHeight + 1;
  }), { message: 'A linked section title must clear the mobile sticky navigation' }).toBe(true);
}

for (const reducedMotion of ['reduce', 'no-preference']) {
  test(`closing Skills restores Contact navigation with ${reducedMotion} motion`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.emulateMedia({ reducedMotion });
    await page.goto('/');
    const contact = page.locator('nav a[href="#contact"]');
    await contact.click();
    await expect(contact).toHaveAttribute('aria-current', 'location');
    // The active item can change during the last pixels of smooth scrolling.
    // Start this disclosure regression only after the Contact destination settles.
    let settledSamples = 0;
    await expect.poll(async () => {
      const atBottom = await page.evaluate(() => Math.abs(
        document.documentElement.scrollHeight - innerHeight - scrollY,
      ) <= 1);
      settledSamples = atBottom ? settledSamples + 1 : 0;
      return settledSamples;
    }, { intervals: [100] }).toBeGreaterThanOrEqual(3);

    const skills = page.locator('#skills');
    await skills.locator('summary').click();
    await expect(skills).toHaveAttribute('open', '');
    await expect(skills).not.toHaveClass(/is-opening|is-closing/);
    await expect(skills.locator('.card-details')).toHaveCSS('opacity', '1');
    await skills.locator('summary').click();
    await expect(skills).not.toHaveAttribute('open', '');
    await expect(page.locator('nav [aria-current="location"]')).toHaveCount(1);
    await expect(contact).toHaveAttribute('aria-current', 'location');
  });
}

test('each expanded section has a working link to its own stable fragment', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  expect(await page.locator('.profile-card').evaluateAll(cards => cards.map(card => card.id))).toEqual(sectionIds);

  for (const id of sectionIds) {
    const card = page.locator(`#${id}`);
    await card.locator('summary').click();
    const link = card.locator('.card-details .section-link');
    await expect(link).toHaveCount(1);
    await expect(link).toHaveAttribute('href', `#${id}`);
    await expect(link).toHaveAccessibleName('Link to this section: ' + await card.locator('.card-title').innerText());
    await expect(link).toBeVisible();
    await link.click();
    await expect.poll(() => page.evaluate(() => location.hash)).toBe(`#${id}`);
    await expect(card).toHaveAttribute('open', '');
    await expect(page.locator('.profile-card[open]')).toHaveCount(1);
  }
});

test('mobile direct fragments and browser history open the matching section in view', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/#honors');
  await expectOpenTitleInView(page, 'honors');

  await page.locator('#skills summary').click();
  await expectOpenTitleInView(page, 'skills');
  await page.locator('#skills .section-link').click();
  await expect(page).toHaveURL(/#skills$/);
  await expectOpenTitleInView(page, 'skills');

  await page.goBack();
  await expect(page).toHaveURL(/#honors$/);
  await expectOpenTitleInView(page, 'honors');
});

test('the existing Profile fragment still lands on its visible heading', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/#profile');
  await expect(page.locator('.profile-card[open]')).toHaveCount(0);
  await expect(page.locator('nav a[href="#profile"]')).toHaveAttribute('aria-current', 'location');
  await expect.poll(() => page.locator('#profile-title').evaluate(title => {
    const box = title.getBoundingClientRect();
    return box.top >= document.querySelector('.topbar').getBoundingClientRect().bottom - 1
      && box.bottom <= innerHeight + 1;
  })).toBe(true);
});

for (const width of [1280, 390]) {
  test(`rapid history return keeps About in view at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/#about');
    await page.evaluate(() => document.fonts.ready);
    await expect(page.locator('nav a[href="#about"]')).toHaveAttribute('aria-current', 'location');

    await page.evaluate(() => { location.hash = 'honors'; });
    await expect(page.locator('#honors')).toHaveAttribute('open', '');
    await page.waitForTimeout(100); // Return while the 500ms reading adjustment is still pending.
    await page.goBack();
    await expect(page).toHaveURL(/#about$/);
    await page.waitForTimeout(700); // An immediate assertion would miss the stale callback.

    await expect(page.locator('nav a[href="#about"]')).toHaveAttribute('aria-current', 'location');
    expect(await page.locator('#about').evaluate(about => {
      const box = about.getBoundingClientRect();
      const nav = document.querySelector('.topbar').getBoundingClientRect();
      const safeTop = nav.width < innerWidth * .5 ? 0 : nav.bottom;
      return box.top >= safeTop - 1 && box.top < innerHeight / 2;
    })).toBe(true);
  });
}

for (const fragment of ['missing-section', '%E0%A4%A']) {
  test(`the fragment ${fragment} leaves disclosure and navigation controls usable`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`/#${fragment}`);
    const academic = page.locator('#academic-work');
    await academic.locator('summary').click();
    await expect(academic).toHaveAttribute('open', '');
    await expect(academic.locator('.card-details')).toHaveCSS('opacity', '1');
    await academic.locator('summary').click();
    await expect(academic).not.toHaveAttribute('open', '');
    await page.locator('nav a[href="#profile"]').click();
    await expect(page).toHaveURL(/#profile$/);
    await expect(page.locator('nav a[href="#profile"]')).toHaveAttribute('aria-current', 'location');
  });
}

test('320px expanded sections keep readable body text and usable line width', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  for (const id of sectionIds) {
    const card = page.locator(`#${id}`);
    await card.locator('summary').click();
    await expect(card).toHaveAttribute('open', '');
    const body = card.locator('.card-details ul');
    const widths = await body.evaluateAll(lists => lists.map(list => list.getBoundingClientRect().width));
    expect(widths).toHaveLength(id === 'academic-work' ? 2 : 1);
    for (const listWidth of widths) expect(listWidth).toBeGreaterThanOrEqual(240);
    const fontSizes = await body.locator('li').evaluateAll(items => items.map(item => parseFloat(getComputedStyle(item).fontSize)));
    expect(fontSizes.length).toBeGreaterThan(0);
    for (const fontSize of fontSizes) expect(fontSize).toBeGreaterThanOrEqual(14);
    expect(await card.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  }
});

test('grouped profile and desktop index follow the same seven sections', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const groups = page.locator('#profile [role="group"]');
  await expect(groups).toHaveCount(2);
  await expect(groups.first()).toHaveAccessibleName('Research and writing');
  await expect(groups.last()).toHaveAccessibleName('Background and qualifications');
  await expect(groups.first().locator('details')).toHaveCount(3);
  await expect(groups.last().locator('details')).toHaveCount(4);
  const index = page.locator('.section-index');
  const links = index.locator('a');
  await expect(links).toHaveText(await page.locator('.card-title').allTextContents());
  for (const id of sectionIds) {
    const link = index.locator(`a[href="#${id}"]`);
    await expect(link).toHaveAttribute('aria-controls', id);
    await link.click();
    const target = page.locator(`#${id}`);
    await expect(target).toHaveAttribute('open', '');
    await expect(target.locator('summary')).toBeFocused();
    await expect(target.locator('.card-title')).toBeInViewport();
    await expect(index.locator('.is-selected')).toHaveCount(1);
    await expect(link).toHaveClass(/is-selected/);
    await expect(page.locator('nav [aria-current="location"]')).toHaveCount(1);
  }
  await page.keyboard.press('Space');
  await expect(page.locator('.profile-card[open]')).toHaveCount(0);
  await expect(index.locator('.is-selected')).toHaveCount(0);
  await links.last().focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#honors')).toHaveAttribute('open', '');
  await expect(page.locator('#honors summary')).toBeFocused();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(index).toBeHidden();
  await expect(page.locator('.primary-nav a:visible')).toHaveCount(3);
});

test('scrolling past a linked section updates navigation without closing it', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 880 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.locator('.section-index a[href="#academic-work"]').click();
  await expect(page.locator('nav a[href="#profile"]')).toHaveAttribute('aria-current', 'location');
  await page.keyboard.press('End');
  await expect(page.locator('#academic-work .card-title')).not.toBeInViewport();
  await expect(page.locator('#academic-work')).toHaveAttribute('open', '');
  await expect(page.locator('nav a[href="#contact"]')).toHaveAttribute('aria-current', 'location');
  await page.locator('.section-index a[href="#honors"]').click();
  await expect(page.locator('#honors .card-title')).toBeInViewport();
  await expect(page.locator('nav a[href="#profile"]')).toHaveAttribute('aria-current', 'location');
});

test('short pages distinguish Profile and Contact at the same scroll limit', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1600 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  for (const id of ['profile', 'contact', 'about']) {
    const link = page.locator(`nav a[href="#${id}"]`);
    await link.click();
    await expect(link).toHaveAttribute('aria-current', 'location');
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  }
});

test('headings and field lists fit beside a reserved scrollbar and enlarged text', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.evaluate(() => document.fonts.ready);
  await page.addStyleTag({ content: 'html { scrollbar-gutter: stable }' });
  for (const width of [320, 375, 881]) {
    await page.setViewportSize({ width, height: 900 });
    for (const scale of [1, 1.5, 2]) {
      const overflow = await page.evaluate(factor => {
        const selectors = 'h1, #profile-title, #contact-title, .lead-fields, .lead-fields li';
        const elements = [...document.querySelectorAll(selectors)];
        for (const el of elements) el.style.removeProperty('font-size');
        const sizes = elements.map(el => parseFloat(getComputedStyle(el).fontSize));
        elements.forEach((el, i) => { el.style.fontSize = sizes[i] * factor + 'px'; });
        const root = document.documentElement;
        return [root, ...elements].filter(el => el.scrollWidth > el.clientWidth + 1
          || el.getBoundingClientRect().right > root.clientWidth + 1).map(el => el.id || el.tagName);
      }, scale);
      expect(overflow, width + 'px at ' + scale + 'x').toEqual([]);
    }
  }
});

test('research fields wrap as complete rows at narrow and sidebar breakpoints', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.evaluate(() => document.fonts.ready);
  for (const width of [320, 375, 390, 680, 681, 880, 881, 1001, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    const rows = await page.locator('.lead-fields li').evaluateAll(fields => {
      const lines = new Map();
      for (const field of fields) {
        const box = field.getBoundingClientRect();
        const top = Math.round(box.top);
        if (box.height > parseFloat(getComputedStyle(field).lineHeight) + 1 || box.right > Math.min(field.parentElement.getBoundingClientRect().right, document.documentElement.clientWidth) + 1) return [];
        lines.set(top, (lines.get(top) || 0) + 1);
      }
      return Array.from(lines.values());
    });
    expect([[4], [2, 2], [1, 1, 1, 1]], `fields at ${width}px`).toContainEqual(rows);
  }
});
