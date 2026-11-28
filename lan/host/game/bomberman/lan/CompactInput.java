package game.bomberman.lan;

import java.nio.ByteBuffer;

final class CompactInput
{
    private static final int PLANT = 5;
    private static final int DETONATE = 6;
    private static final CompactInput DETONATION = new CompactInput("detonate", 0, 0, 0);
    final String type;
    final int direction;
    final long sequence;
    final long generation;

    private CompactInput(String type, int direction, long sequence, long generation)
    {
        this.type = type;
        this.direction = direction;
        this.sequence = sequence;
        this.generation = generation;
    }

    /**
     * Reads one negotiated browser action.
     * @param payload complete binary frame
     * @return action or null for a malformed frame
     */
    static CompactInput decode(byte[] payload)
    {
        if (payload.length == 0 || payload.length > 17)
        {
            return null;
        }
        int opcode = payload[0] & 255;
        if (opcode == DETONATE)
        {
            return payload.length == 1 ? DETONATION : null;
        }
        if (opcode > PLANT)
        {
            return null;
        }
        ByteBuffer fields = ByteBuffer.wrap(payload, 1, payload.length - 1);
        long sequence = unsigned(fields);
        long generation = opcode == PLANT ? unsigned(fields) : 0;
        if (sequence < 0 || generation < 0 || fields.hasRemaining())
        {
            return null;
        }
        return opcode == PLANT ? new CompactInput("bomb", 0, sequence, generation)
            : new CompactInput("move", opcode, sequence, 0);
    }

    /**
     * Reads an unsigned variable length integer representable exactly by JavaScript.
     * @param fields unread bytes following the opcode
     * @return the next integer or a negative value for invalid input
     */
    private static long unsigned(ByteBuffer fields)
    {
        long result = 0;
        for (int shift = 0; fields.hasRemaining(); shift += 7)
        {
            int b = fields.get() & 255;
            if (shift == 49 && b > 15)
            {
                return -1;
            }
            result |= (long) (b & 127) << shift;
            if (b < 128)
            {
                return b == 0 && shift > 0 ? -1 : result;
            }
        }
        return -1;
    }
}
