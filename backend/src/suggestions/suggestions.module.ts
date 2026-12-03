import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { GeminiService } from './gemini.service.js';
import { SuggestionsController } from './suggestions.controller.js';
import { SuggestionsService } from './suggestions.service.js';

@Module({
  imports: [PrismaModule, AuthModule],
  providers: [GeminiService, SuggestionsService],
  controllers: [SuggestionsController],
})
export class SuggestionsModule {}
