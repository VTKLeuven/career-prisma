/**
 * An e-mail address that, when it has to wrap, breaks right after the "@"
 * (an optional break, <wbr>) instead of somewhere inside the name. Pair it with
 * a wrapping rule that only breaks words as a last resort (`wrap-anywhere`),
 * so a part that is longer than the line on its own can still wrap.
 */
export function EmailText({ email }: { email: string }) {
  const at = email.lastIndexOf("@")
  if (at <= 0) return <>{email}</>
  return (
    <>
      {email.slice(0, at + 1)}
      <wbr />
      {email.slice(at + 1)}
    </>
  )
}
