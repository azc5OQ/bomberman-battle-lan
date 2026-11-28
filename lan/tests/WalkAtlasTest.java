package game.bomberman.lan;

import java.awt.image.BufferedImage;
import java.io.File;
import java.io.IOException;
import java.util.Arrays;
import javax.imageio.ImageIO;

public final class WalkAtlasTest
{
    private static void checkSpan(BufferedImage frame, int y, int first, int last, String pose)
    {
        for (int x = 0; x < frame.getWidth(); x++)
        {
            boolean opaque = (frame.getRGB(x, y) >>> 24) != 0;
            if (opaque != (x >= first && x <= last))
            {
                throw new AssertionError(pose + " shifted at (" + x + ", " + y + ")");
            }
        }
    }

    /**
     * Verifies the standing and walking drawings for all 64 suits.
     * @param args optional atlas path when running outside the lan directory
     * @throws IOException if the image cannot be read
     */
    public static void main(String[] args) throws IOException
    {
        File file = new File(args.length == 0 ? "assets/web/players.png" : args[0]);
        BufferedImage sheet = ImageIO.read(file);
        for (int suit = 0; suit < 64; suit++)
        {
            for (int facing = 0; facing < 4; facing++)
            {
                int[][] feet = new int[3][];
                BufferedImage standing = sheet.getSubimage(facing * 72, suit * 26, 24, 26);
                int[] visor = standing.getRGB(5, 7, 13, 5, null, 0, 13);
                for (int step = 0; step < 3; step++)
                {
                    String pose = "Suit " + suit + ", facing " + facing + ", pose " + step;
                    BufferedImage frame = sheet.getSubimage((facing * 3 + step) * 24, suit * 26, 24, 26);
                    checkSpan(frame, 9, 5, 17, pose);
                    checkSpan(frame, 24, 7, 15, pose);
                    checkSpan(frame, 25, 0, -1, pose);
                    if (facing < 3 && !Arrays.equals(visor, frame.getRGB(5, 7, 13, 5, null, 0, 13)))
                    {
                        throw new AssertionError(pose + " shifted the visor");
                    }
                    feet[step] = frame.getRGB(0, 19, 24, 4, null, 0, 24);
                    for (int earlier = 0; earlier < step; earlier++)
                    {
                        if (Arrays.equals(feet[step], feet[earlier]))
                        {
                            throw new AssertionError(pose + " repeated the feet from pose " + earlier);
                        }
                    }
                }
            }
        }
        System.out.println("Verified 768 walking poses");
    }
}
