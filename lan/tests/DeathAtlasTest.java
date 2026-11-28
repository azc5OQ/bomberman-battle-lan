package game.bomberman.lan;

import java.awt.image.BufferedImage;
import java.io.File;
import java.io.IOException;
import javax.imageio.ImageIO;

public final class DeathAtlasTest
{
    /**
     * Checks the eight original white poses and each suit's floor position.
     * @param args optional player atlas path when testing a candidate image
     * @throws IOException if a sprite sheet cannot be read
     */
    public static void main(String[] args) throws IOException
    {
        BufferedImage players = ImageIO.read(new File(args.length == 0 ? "assets/web/players.png" : args[0]));
        BufferedImage source = ImageIO.read(new File("assets/web/sprites.png"));
        // Each set contains sixteen suits and sixty pixels of ceremony artwork.
        if (players.getHeight() == 0 || players.getHeight() % 476 != 0)
        {
            throw new AssertionError("Unexpected player atlas height");
        }
        int colors = players.getHeight() / 476 * 16;
        for (int pose = 0; pose < 8; pose++)
        {
            int sourceX = pose == 0 ? 288 : (pose - 1) * 24;
            int sourceY = pose == 0 ? 0 : 24;
            for (int suit = 0; suit < colors; suit++)
            {
                BufferedImage frame = players.getSubimage((12 + pose) * 24, suit * 26, 24, 26);
                int left = frame.getWidth();
                int right = -1;
                int floorHalfWidth = pose < 6 ? 4 : 2;
                for (int y = 0; y < frame.getHeight(); y++)
                {
                    for (int x = 0; x < frame.getWidth(); x++)
                    {
                        int color = frame.getRGB(x, y);
                        boolean opaque = (color >>> 24) != 0;
                        if (suit == 0)
                        {
                            int reference = y >= 3 && y < 25 ? source.getRGB(sourceX + x, sourceY + y - 3) : 0;
                            if (color != reference)
                            {
                                throw new AssertionError("White pose " + (pose + 1) + " differs at " + x + ", " + y);
                            }
                        }
                        if ((y == 24 && opaque != (Math.abs(x - 11) <= floorHalfWidth)) || (y == 25 && opaque))
                        {
                            throw new AssertionError("Floor shifted in suit " + suit + ", pose " + (pose + 1));
                        }
                        if (opaque)
                        {
                            left = Math.min(left, x);
                            right = Math.max(right, x);
                        }
                    }
                }
                int edge = pose == 0 || pose == 4 || pose == 5 ? 2 : 1;
                if (left != edge || right != 22 - edge)
                {
                    throw new AssertionError("Outline clipped in suit " + suit + ", pose " + (pose + 1));
                }
            }
        }
        System.out.println("Verified " + (8 * colors) + " death poses");
    }
}
