// list_bookings: your calendar bookings, upcoming, past or cancelled.
type Input = { scope: 'upcoming' | 'past' | 'cancelled' };

const DAY = 24 * 60 * 60 * 1000;

export async function main({ macro }: CodeContext) {
  const input = {} as Input;
  const now = Date.now();
  const from = new Date(input.scope === 'upcoming' ? now : now - 365 * DAY).toISOString();
  const to = new Date(input.scope === 'past' ? now : now + 365 * DAY).toISOString();
  const all = await macro.calendar.booking.bookings({ from, to });
  const bookings = [];
  for (const booking of all) {
    const status = await booking.status();
    if ((input.scope === 'cancelled') !== (status === 'cancelled')) continue;
    bookings.push({
      id: booking.id,
      title: await booking.title(),
      guestName: await booking.name(),
      guestEmail: await booking.email(),
      startsAt: await booking.startsAt(),
      endsAt: await booking.endsAt(),
      status,
    });
  }
  return { data: { bookings } };
}
