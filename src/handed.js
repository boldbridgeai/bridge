import { useLayoutEffect, useState } from 'react'

// What a view was asked for from elsewhere before it was open (someone's page in Meetings › People,
// a tag), kept in a variable until it opens: useState, starting with it. peek() reads it, take()
// reads it and clears it. It's cleared only once the view is on the page: React may draw a view
// that's opening twice and throw the first away (its code just come, the page busy), and one that
// cleared it as it was drawn left nothing for the second.
export function useHanded(peek, take) {
  const [value, setValue] = useState(peek)
  useLayoutEffect(() => { const x = take(); if (x != null) setValue(x) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return [value, setValue]
}
