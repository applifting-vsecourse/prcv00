import { createContext, useContext } from "react"

// Where a like button reports that its like wasn't saved. Provided by the
// list or conversation around it (LikeMessages), so the message stays on the
// page even when the quack itself is gone. Without one, nothing is shown.
export const LikeMessageContext = createContext<(message: string | null) => void>(() => undefined)

export const useLikeMessage = () => useContext(LikeMessageContext)
