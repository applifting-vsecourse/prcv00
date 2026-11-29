import { ApiProperty } from '@nestjs/swagger';

// What liking or taking a like back answers with (docs/adr/0004).
export class QuackLikesResponseDto {
  @ApiProperty({ description: 'How many people like the quack' })
  likeCount!: number;

  @ApiProperty({ description: 'Whether the signed-in user likes it' })
  likedByMe!: boolean;
}
