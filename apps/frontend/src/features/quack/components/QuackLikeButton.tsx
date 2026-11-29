import { Heart } from "lucide-react"

import { Toggle } from "@/components/ui/toggle"
import { cn } from "@/lib/utils"

import type { Quack } from "@/features/quack/api/quackSchemas"
import { useLikeMessage } from "@/features/quack/hooks/useLikeMessage"
import { useLikeQuack } from "@/features/quack/hooks/useLikeQuack"

const likesLabel = (count: number) => (count === 1 ? "1 like" : `${count} likes`)

// A toggle: pressed (highlighted) while I like the quack. The count changes
// at once and goes back if the server doesn't save it.
export function QuackLikeButton({ quack }: { quack: Quack }) {
  const showMessage = useLikeMessage()
  const like = useLikeQuack(quack.id, showMessage)

  return (
    <Toggle
      size="sm"
      pressed={quack.likedByMe}
      onPressedChange={(isPressed) => like.mutate(isPressed)}
      aria-label={`Like, ${likesLabel(quack.likeCount)}`}
    >
      <Heart
        aria-hidden="true"
        className={cn(quack.likedByMe && "fill-current")}
      />
      {quack.likeCount}
    </Toggle>
  )
}

// The welcome page's preview: the count, but nothing to click.
export function QuackLikeCount({ count }: { count: number }) {
  return (
    <span className="inline-flex items-center gap-2 px-2 text-sm text-muted-foreground">
      <Heart
        aria-hidden="true"
        className="size-4"
      />
      {count}
      <span className="sr-only">{count === 1 ? "like" : "likes"}</span>
    </span>
  )
}
