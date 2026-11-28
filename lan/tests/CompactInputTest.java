package game.bomberman.lan;

public final class CompactInputTest
{
    private static CompactInput read(int... octets)
    {
        byte[] payload = new byte[octets.length];
        for (int i = 0; i < octets.length; i++)
        {
            payload[i] = (byte) octets[i];
        }
        return CompactInput.decode(payload);
    }

    private static void reject(int... octets)
    {
        if (read(octets) != null)
        {
            throw new AssertionError("Accepted a malformed input");
        }
    }

    public static void main(String[] args)
    {
        for (int direction = 0; direction <= 4; direction++)
        {
            CompactInput move = read(direction, 128, 1);
            if (move == null || !move.type.equals("move") || move.direction != direction || move.sequence != 128)
            {
                throw new AssertionError("Movement sequence did not survive the first byte boundary");
            }
        }
        CompactInput plant = read(5, 127, 255, 255, 255, 255, 255, 255, 255, 15);
        if (plant == null || !plant.type.equals("bomb") || plant.sequence != 127 || plant.generation != 9007199254740991L)
        {
            throw new AssertionError("Planting lost the sequence or round generation");
        }
        CompactInput detonate = read(6);
        if (detonate == null || !detonate.type.equals("detonate"))
        {
            throw new AssertionError("A single byte must detonate");
        }
        reject();
        reject(7);
        reject(2);
        reject(2, 128);
        reject(2, 128, 0);
        reject(2, 255, 255, 255, 255, 255, 255, 255, 16);
        reject(5, 3);
        reject(5, 1, 2, 3);
        reject(6, 0);
    }
}
