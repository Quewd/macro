/**
 * The old guest "Create an account to get started" bar. Signed-out visitors
 * on app pages are now sent to sign-in (see `withAuth`), so the bar is no
 * longer drawn; the export stays so the layout's mount point keeps working.
 */
export default function Banner() {
  return null;
}
