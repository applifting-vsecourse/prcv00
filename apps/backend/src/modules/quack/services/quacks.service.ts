import {
  extractHashtags,
  normalizeHashtag,
} from '@/modules/quack/domain/hashtag';
import {
  InvalidReplyError,
  NotQuackAuthorError,
  Quack,
  QuackLikes,
  QuackMood,
  QuackNotFoundError,
} from '@/modules/quack/domain/quack';
import { QuackRepository } from '@/modules/quack/repositories/quack.repository';
import { Identity, isAdmin } from '@/shared/auth/domain/identity';
import { Injectable } from '@nestjs/common';

// People type handles the way they see them ("@alice"); the username is stored
// without the "@". A blank term means "no filter", not "match nothing".
const normalizeSearchTerm = (search?: string): string | undefined => {
  const term = search?.trim().replace(/^@/, '').trim();
  return term ? term : undefined;
};

// A link carries "vse", but "#vse" or "#VSE" typed into the URL works too.
const normalizeTagFilter = (tag?: string): string | undefined => {
  const body = tag?.trim().replace(/^#/, '');
  return body ? normalizeHashtag(body) : undefined;
};

@Injectable()
export class QuacksService {
  constructor(private readonly quackRepository: QuackRepository) {}

  async getQuacks(
    viewer: Identity,
    filter: { search?: string; mine?: boolean; tag?: string } = {},
  ): Promise<Quack[]> {
    return this.quackRepository.getQuacks({
      search: normalizeSearchTerm(filter.search),
      viewerId: viewer.id,
      // "Mine" is always the session's user, never an id from the request.
      authorId: filter.mine ? viewer.id : undefined,
      hashtag: normalizeTagFilter(filter.tag),
    });
  }

  // The whole conversation `quackId` belongs to, oldest first.
  async getConversation(viewer: Identity, quackId: string): Promise<Quack[]> {
    return this.quackRepository.getConversation(quackId, viewer.id);
  }

  async createQuack(
    user: Identity,
    quackData: {
      text: string;
      mood: QuackMood | null;
      poll: { options: string[] } | null;
      // Set for a reply: the quack (or reply) it answers.
      parentId?: string | null;
    },
  ): Promise<Quack> {
    if (quackData.parentId) {
      // A reply is text only (replies story, decision 9).
      if (quackData.mood || quackData.poll) throw new InvalidReplyError();
      return this.quackRepository.createReply({
        parentId: quackData.parentId,
        text: quackData.text,
        userId: user.id,
        hashtags: extractHashtags(quackData.text),
      });
    }

    return this.quackRepository.createQuack({
      text: quackData.text,
      mood: quackData.mood,
      poll: quackData.poll,
      // the author is taken from the session, never from the request body
      userId: user.id,
      // Read from the text here, never sent by the client, so the stored tags
      // always match what the quack says.
      hashtags: extractHashtags(quackData.text),
    });
  }

  // Anyone signed in may like any live quack, their own included, so there is
  // no author check. Who likes is always the session's user; the repository
  // refuses missing and deleted quacks (docs/adr/0004).
  async likeQuack(user: Identity, quackId: string): Promise<QuackLikes> {
    return this.quackRepository.likeQuack(quackId, user.id);
  }

  async unlikeQuack(user: Identity, quackId: string): Promise<QuackLikes> {
    return this.quackRepository.unlikeQuack(quackId, user.id);
  }

  // Without replies the quack is gone; with replies only its content and
  // author are (a placeholder). The repository decides which, in one
  // transaction (docs/adr/0002).
  async deleteQuack(user: Identity, quackId: string): Promise<void> {
    // null also for a placeholder: it has no author, so it can't be deleted.
    const authorId = await this.quackRepository.findAuthorId(quackId);
    if (!authorId) throw new QuackNotFoundError(quackId);

    // Admins may delete anyone's quack (moderation); everyone else only their own.
    const admin = isAdmin(user);
    if (authorId !== user.id && !admin) throw new NotQuackAuthorError();

    // A regular user's delete stays scoped to themselves, not to the author
    // looked up above, so it can never remove someone else's quack.
    const scopeToAuthorId = admin ? authorId : user.id;

    // false: it was deleted between the check and now (e.g. another tab).
    if (!(await this.quackRepository.deleteQuack(quackId, scopeToAuthorId))) {
      throw new QuackNotFoundError(quackId);
    }
  }
}
