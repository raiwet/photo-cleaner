// The Photo Cleaner's tests. tests/files/ has small made-up photos with made-up details in them.
import fs from 'node:fs/promises';
import vm from 'node:vm';
import { test, expect, toolTests } from './.site/tests/kit/common.mjs';

toolTests({ name: 'Photo Cleaner' });

const Details = vm.runInNewContext(`${await fs.readFile('../docs/assets/js/details.js', 'utf8')}; Details`, { TextDecoder, Uint8Array, DataView });
const bytes = async path => new Uint8Array(await fs.readFile(path));
const details = async path => Object.fromEntries(Details.read(await bytes(path)).found.map(({ name, value }) => [name, value]));
const add = (page, ...names) => page.setInputFiles('#files', names.map(name => `files/${name}`));
const settled = page => expect(page.locator('#photos')).not.toContainText('Reading it');
async function download(page) {
	const [file] = await Promise.all([page.waitForEvent('download'), page.click('#download')]);
	return { name: file.suggestedFilename(), path: await file.path() };
}
// The size of a picture, and its colour near the top left corner, as the browser shows it
const look = (page, data, type) => page.evaluate(async ([data, type]) => {
	const image = new Image();
	image.src = `data:${type};base64,${data}`;
	await image.decode();
	const canvas = Object.assign(document.createElement('canvas'), { width: image.naturalWidth, height: image.naturalHeight }), pen = canvas.getContext('2d');
	pen.drawImage(image, 0, 0);
	const [red, green, blue] = pen.getImageData(10, 10, 1, 1).data;
	return { width: canvas.width, height: canvas.height, corner: red > 150 && green < 100 && blue < 100 ? 'red' : `${red} ${green} ${blue}` };
}, [Buffer.from(data).toString('base64'), type]);

test('finds what’s hidden in each kind of photo', async () => {
	expect(await details('files/phone.jpg')).toEqual({
		'Location': '50.44520, -104.61890', 'Height above sea level': '577 m', 'Direction it was facing': '91°',
		'Taken': '2026-12-20 14:03:11 -06:00', 'Camera': 'Apple iPhone 17 Pro', 'Lens': 'iPhone 17 Pro back camera', 'Camera serial number': 'SN-0042',
		'Settings': '1/120 s, f/1.8, ISO 64', 'Maker’s own notes': 'Yes', 'Software': '26.1', 'Photographer': 'M. Example',
		'A small preview': 'Yes', 'Comment': 'Core shed, box 12', 'A short video (a motion photo)': 'Yes',
	});
	expect(await details('files/phone.heic')).toMatchObject({ 'Location': '50.44520, -104.61890', 'Taken': '2026-12-20 14:03:11 -06:00', 'Editing notes': 'Yes' });
	expect(await details('files/web.webp')).toMatchObject({ 'Location': '50.44520, -104.61890' });
	expect(await details('files/drawing.png')).toEqual({ 'Author': 'M. Example', 'Creation Time': '2026-12-20' });
	expect(await details('files/plain.jpg')).toEqual({});
	expect(Details.read(new TextEncoder().encode('not a photo')).kind).toBe('');
});

test('takes everything out of a JPG but the picture, its colours and which way up it is', async () => {
	const original = await bytes('files/phone.jpg'), clean = Details.strip(original);
	expect(Details.read(clean)).toMatchObject({ kind: 'jpg', turned: 6, found: [] });
	const all = Buffer.from(clean).toString('latin1');
	for (const words of ['Apple', 'iPhone', '2026', 'Example', 'SN-0042', 'Core shed', 'ftyp']) expect(all, words).not.toContain(words);
	expect(all).toContain('ICC_PROFILE');
	const picture = file => { const text = Buffer.from(file).toString('latin1'), start = text.lastIndexOf('\xff\xda'); return text.slice(start, text.indexOf('\xff\xd9', start)); };
	expect(picture(clean)).toBe(picture(original));
	expect(Details.strip(original.slice(0, 3000))).toBe(null);  // cut short: not one it can follow
});

test('shows what’s hidden first, then cleans and shrinks, on a phone too', async ({ page }) => {
	await page.goto('./');
	await add(page, 'phone.jpg');
	await expect(page.locator('#status')).toHaveText('This photo says where it was taken.');
	await expect(page.locator('.photo')).toContainText('50.44520, -104.61890');
	await expect(page.locator('.photo')).toContainText('300 × 400');  // the right way up
	await page.click('label:has([name="size"][value="own"])');
	await page.fill('#own-size', '200');
	await page.click('#clean');
	await expect(page.locator('#status')).toContainText('1 photo cleaned');
	await expect(page.locator('.photo')).toContainText('Taken out: location, date, camera, names, other notes');
	const { name, path } = await download(page), data = await bytes(path);
	expect(name).toBe('phone.jpg');
	expect(Details.read(data).found).toEqual([]);
	expect(await look(page, data, 'image/jpeg')).toEqual({ width: 150, height: 200, corner: 'red' });
});

test('Best, at the same size, leaves the picture exactly as it was, on a phone too', async ({ page }) => {
	await page.goto('./');
	await add(page, 'phone.jpg');
	await page.click('label:has([value="best"])');
	await page.click('#clean');
	const data = await bytes((await download(page)).path);
	expect(Buffer.from(data).equals(Buffer.from(Details.strip(await bytes('files/phone.jpg'))))).toBe(true);
	expect(await look(page, data, 'image/jpeg')).toEqual({ width: 300, height: 400, corner: 'red' });
});

test('turns HEIC into JPG, on a phone too', async ({ page }) => {
	await page.goto('./');
	await add(page, 'phone.heic');
	await settled(page);
	await expect(page.locator('.photo')).toContainText('400 × 300');
	await page.click('#clean');
	const { name, path } = await download(page), data = await bytes(path);
	expect(name).toBe('phone.jpg');
	expect(Details.read(data)).toMatchObject({ kind: 'jpg', found: [] });
	expect(await look(page, data, 'image/jpeg')).toEqual({ width: 400, height: 300, corner: 'red' });
});

test('the HEIC reader loads only when it’s needed', async ({ page }) => {
	const asked = [];
	page.context().on('request', request => asked.push(request.url()));
	const reader = () => asked.filter(address => address.endsWith('libheif.wasm')).length;
	await page.goto('./');
	await add(page, 'phone.jpg', 'drawing.png');
	await settled(page);
	expect(reader()).toBe(0);
	await add(page, 'phone.heic');
	await settled(page);
	expect(reader()).toBeGreaterThan(0);
});

test('several at once download together, with names of their own', async ({ page }) => {
	await page.goto('./');
	await add(page, 'phone.jpg', 'phone.heic', 'drawing.png', 'web.webp');
	await settled(page);
	await expect(page.locator('#status')).toHaveText('3 of 4 photos say where they were taken.');
	await page.click('#clean');
	await expect(page.locator('#status')).toContainText('4 photos cleaned');
	const zipped = async () => {
		const { name, path } = await download(page), text = (await fs.readFile(path)).toString('latin1');
		expect(name).toBe('photos.zip');
		return [...text.matchAll(/PK\x01\x02[\s\S]{42}([\w ().-]+?)(?=PK)/g)].map(found => found[1]);
	};
	expect(await zipped()).toEqual(['phone.jpg', 'phone (2).jpg', 'drawing.png', 'web.jpg']);
	await page.check('#plain-names');
	expect(await zipped()).toEqual(['photo-1.jpg', 'photo-2.jpg', 'photo-3.png', 'photo-4.jpg']);
	await page.check('#png-to-jpg');  // changes what comes out, so they need cleaning again
	await expect(page.locator('#download')).toBeHidden();
	await page.click('#clean');
	expect(await zipped()).toEqual(['photo-1.jpg', 'photo-2.jpg', 'photo-3.jpg', 'photo-4.jpg']);
});

test('the .zip opens elsewhere, with every file whole', async ({ page }) => {
	const { execFileSync } = await import('node:child_process');
	await page.goto('./');
	await add(page, 'phone.jpg', 'plain.jpg');
	await settled(page);
	await page.click('#clean');
	expect(execFileSync('unzip', ['-t', (await download(page)).path]).toString()).toContain('No errors detected');
});

test('says so when a file isn’t a photo, and cleans the rest', async ({ page }) => {
	await page.goto('./');
	await page.setInputFiles('#files', [
		{ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') },
		{ name: 'broken.jpg', mimeType: 'image/jpeg', buffer: (await fs.readFile('files/plain.jpg')).subarray(0, 40) },
	]);
	await add(page, 'plain.jpg');
	await settled(page);
	await expect(page.locator('.photo').nth(0)).toContainText('isn’t a kind of photo');
	await expect(page.locator('.photo').nth(1)).toContainText('can’t open it');
	await expect(page.locator('#clean')).toHaveText('Clean 1 photo');
	await page.click('[aria-label="Remove notes.txt"]');
	await expect(page.locator('.photo')).toHaveCount(2);
	await page.click('#clean');
	await expect(page.locator('#status')).toContainText('1 photo cleaned');
});

test('on a phone, nothing is wider than the screen', async ({ page }) => {
	await page.setViewportSize({ width: 360, height: 740 });
	await page.goto('./');
	await add(page, 'phone.jpg');
	await settled(page);
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});
