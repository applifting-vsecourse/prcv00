import { useState, type ReactNode } from "react"

import { Alert, AlertDescription } from "@/components/ui/alert"

import { LikeMessageContext } from "@/features/quack/hooks/useLikeMessage"

// Shows above a list or conversation that a like wasn't saved, or that the
// quack was deleted meanwhile. It is here, not on the quack, because a
// deleted quack leaves the list when it reloads, and the message must stay.
export function LikeMessages({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState<string | null>(null)

  return (
    <LikeMessageContext value={setMessage}>
      {message ? (
        <Alert
          variant="destructive"
          className="mb-4"
        >
          <AlertDescription>{message}</AlertDescription>
        </Alert>
      ) : null}
      {children}
    </LikeMessageContext>
  )
}
