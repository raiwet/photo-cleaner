// Opens a HEIC photo with libheif (in ../lib/libheif/), off to the side so the page doesn't freeze.
// Only browsers that can't open HEIC themselves start this, so most never load it.
importScripts('../lib/libheif/libheif.js');
const library = libheif({ locateFile: file => new URL(`../lib/libheif/${file}`, location.href).href });

self.addEventListener('message', async ({ data: { id, bytes } }) => {
	try {
		const heif = await (library.ready || library), images = new heif.HeifDecoder().decode(bytes);
		if (!images.length) throw new Error('No picture in it');
		const image = images.find(each => each.is_primary && each.is_primary()) || images[0], width = image.get_width(), height = image.get_height();
		const picture = await new Promise((done, failed) => image.display({ data: new Uint8ClampedArray(width * height * 4), width, height }, shown => shown ? done(shown) : failed(new Error('Couldn’t open it'))));
		images.forEach(each => each.free && each.free());
		self.postMessage({ id, width, height, pixels: picture.data.buffer }, [picture.data.buffer]);
	} catch (e) {
		self.postMessage({ id, problem: String(e && e.message || e) });
	}
});
