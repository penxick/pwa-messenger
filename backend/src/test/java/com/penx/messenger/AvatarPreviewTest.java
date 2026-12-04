package com.penx.messenger;

import com.penx.messenger.service.AvatarPreview;
import org.junit.jupiter.api.Test;
import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import static org.junit.jupiter.api.Assertions.*;

class AvatarPreviewTest {
    private static byte[] image(int width, int height, String format, boolean alpha) throws Exception {
        var image = new BufferedImage(width, height, alpha ? BufferedImage.TYPE_INT_ARGB : BufferedImage.TYPE_INT_RGB);
        var random = new java.util.Random(42);
        for (int y = 0; y < height; y++) for (int x = 0; x < width; x++)
            image.setRGB(x, y, (alpha ? 0x60000000 : 0xff000000) | random.nextInt(0x1000000));
        var output = new ByteArrayOutputStream();
        assertTrue(ImageIO.write(image, format, output));
        return output.toByteArray();
    }
    @Test void bigPngKeepsAspectAndReducesBytes() throws Exception {
        byte[] original = image(1600, 800, "png", false);
        var result = AvatarPreview.create(original, "image/png");
        var preview = ImageIO.read(new ByteArrayInputStream(result.bytes()));
        assertEquals(320, preview.getWidth());
        assertEquals(160, preview.getHeight());
        assertTrue(result.bytes().length < original.length);
        assertEquals("image/png", result.contentType());
        System.out.println("AVATAR PNG fixture bytes=" + original.length + " preview=" + result.bytes().length);
    }
    @Test void smallImageRetainsByteIdentity() throws Exception {
        byte[] original = image(100, 50, "png", true);
        assertSame(original, AvatarPreview.create(original, "image/png").bytes());
    }
    @Test void transparencySurvives() throws Exception {
        var result = AvatarPreview.create(image(900, 600, "png", true), "image/png");
        var preview = ImageIO.read(new ByteArrayInputStream(result.bytes()));
        assertEquals(320, preview.getWidth());
        assertTrue(preview.getColorModel().hasAlpha());
        assertEquals(0x60, preview.getRGB(100, 100) >>> 24);
    }
    @Test void jpegWithoutExifResizes() throws Exception {
        byte[] original = image(800, 1200, "jpeg", false);
        var result = AvatarPreview.create(original, "image/jpeg");
        var preview = ImageIO.read(new ByteArrayInputStream(result.bytes()));
        assertEquals(320, preview.getHeight());
        assertEquals(213, preview.getWidth());
        assertTrue(result.bytes().length < original.length);
        System.out.println("AVATAR JPEG fixture bytes=" + original.length + " preview=" + result.bytes().length);
    }
    @Test void exifAndUnsupportedAndCorruptInputsRetainOriginal() throws Exception {
        byte[] jpeg = image(900, 600, "jpeg", false);
        var bytes = new ByteArrayOutputStream();
        bytes.write(jpeg, 0, 2);
        bytes.write(new byte[]{(byte)255, (byte)225, 0, 8, 'E', 'x', 'i', 'f', 0, 0});
        bytes.write(jpeg, 2, jpeg.length - 2);
        byte[] exif = bytes.toByteArray();
        assertSame(exif, AvatarPreview.create(exif, "image/jpeg").bytes());
        byte[] app2 = exif.clone(); app2[3] = (byte)226;
        assertSame(app2, AvatarPreview.create(app2, "image/jpeg").bytes());
        byte[] gif = image(400, 400, "gif", false);
        assertSame(gif, AvatarPreview.create(gif, "image/gif").bytes());
        byte[] corrupt = {1, 2, 3};
        assertSame(corrupt, AvatarPreview.create(corrupt, "image/png").bytes());
        assertSame(corrupt, AvatarPreview.create(corrupt, "image/jpeg").bytes());
        assertSame(corrupt, AvatarPreview.create(corrupt, "image/webp").bytes());
        assertSame(corrupt, AvatarPreview.create(corrupt, "image/svg+xml").bytes());
    }
    @Test void animatedPngIsPreserved() throws Exception {
        byte[] png = image(600, 400, "png", false);
        // Insert an acTL chunk before IDAT; preservation is checked before decoding.
        var output = new ByteArrayOutputStream();
        output.write(png, 0, 33);
        output.write(new byte[]{0,0,0,8,'a','c','T','L',0,0,0,2,0,0,0,0,0,0,0,0});
        output.write(png, 33, png.length - 33);
        byte[] animated = output.toByteArray();
        assertSame(animated, AvatarPreview.create(animated, "image/png").bytes());
    }
    @Test void pngColourProfileAndExifMetadataArePreserved() throws Exception {
        byte[] png = image(600, 400, "png", false);
        for (String chunk : new String[]{"iCCP", "eXIf"}) {
            var output = new ByteArrayOutputStream(); output.write(png, 0, 33);
            output.write(new byte[]{0,0,0,1});
            output.write(chunk.getBytes(java.nio.charset.StandardCharsets.US_ASCII));
            output.write(new byte[]{0,0,0,0,0}); output.write(png, 33, png.length - 33);
            byte[] metadata = output.toByteArray();
            assertSame(metadata, AvatarPreview.create(metadata, "image/png").bytes());
        }
    }
}
