// list_bookings: your calendar bookings, upcoming, past or cancelled.
type Input = { scope: 'upcoming' | 'past' | 'cancelled' };

const DAY = 24 * 60 * 60 * 1000;

export async function main({ macro }: CodeContext) {
  const input = {} as Input;
  const now = Date.now();
  const from = new Date(input.scope === 'upcoming' ? now : now - 365 * DAY).toISOString();
  const to = new Date(input.scope === 'past' ? now : now + 365 * DAY).toISOString();
  const all = await macro.calendar.booking.bookings({ from, to });
  const read = await mapLimit(all, async (booking) => {
    const [status, title, guestName, guestEmail, startsAt, endsAt] = await Promise.all([
      booking.status(),
      booking.title(),
      booking.name(),
      booking.email(),
      booking.startsAt(),
      booking.endsAt(),
    ]);
    return { id: booking.id, title, guestName, guestEmail, startsAt, endsAt, status };
  });
  const bookings = read.filter((booking) => (input.scope === 'cancelled') === (booking.status === 'cancelled'));
  return { data: { bookings } };
}
