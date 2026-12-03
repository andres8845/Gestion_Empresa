import {
  Body,
  Controller,
  Get,
  Header,
  Post,
  Query,
  Req,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { readSessionToken } from '../auth/session-cookie.js';
import { SuggestionSettingsDto } from './suggestions.dto.js';
import { SuggestionsService } from './suggestions.service.js';

@ApiTags('Sugerencias')
@ApiCookieAuth('md_session')
@Controller('sugerencias')
@UsePipes(
  new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  }),
)
export class SuggestionsController {
  constructor(private readonly suggestions: SuggestionsService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary:
      'Calcular reposición y recuperar IA guardada, sin llamadas facturables',
  })
  async list(
    @Req() request: Request,
    @Query() settings: SuggestionSettingsDto,
  ) {
    return {
      success: true,
      data: await this.suggestions.analyze(
        readSessionToken(request.headers.cookie),
        settings,
        false,
      ),
    };
  }

  @Post('analizar')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary:
      'Interpretar la reposición con Gemini, reutilizando cache y con límite diario',
  })
  async generate(
    @Req() request: Request,
    @Body() settings: SuggestionSettingsDto,
  ) {
    return {
      success: true,
      data: await this.suggestions.analyze(
        readSessionToken(request.headers.cookie),
        settings,
        true,
      ),
    };
  }
}
