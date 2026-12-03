import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Post,
  Req,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import {
  ApiBody,
  ApiCookieAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';

import { readSessionToken } from '../auth/session-cookie.js';
import { OpenCashDto } from './dto/open-cash.dto.js';
import { CashService } from './cash.service.js';
import { CloseCashDto } from './dto/close-cash.dto.js';

@ApiTags('Caja')
@Controller('caja')
export class CashController {
  constructor(private readonly cash: CashService) {}

  @Get('resumen')
  @Header('Cache-Control', 'no-store')
  @ApiCookieAuth('md_session')
  @ApiOperation({
    summary: 'Resumen completo de la caja abierta, sin límite de ventas',
  })
  async summary(@Req() request: Request) {
    return this.cash.getSummary(readSessionToken(request.headers.cookie));
  }

  @Get('ultimo-cierre')
  @Header('Cache-Control', 'no-store')
  @ApiCookieAuth('md_session')
  @ApiOperation({
    summary: 'Consultar el último cierre persistido en PostgreSQL',
  })
  async lastClosed(@Req() request: Request) {
    return this.cash.getLastClosed(readSessionToken(request.headers.cookie));
  }

  @Post('cerrar')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiCookieAuth('md_session')
  @ApiOperation({
    summary:
      'Cerrar caja, calcular el cuadre y guardar sus importes en una transacción',
  })
  @ApiBody({ type: CloseCashDto })
  @ApiResponse({ status: 200, description: 'Cierre guardado.' })
  @ApiResponse({ status: 400, description: 'Efectivo o ID inválidos.' })
  @ApiResponse({ status: 401, description: 'Sesión inválida.' })
  @ApiResponse({
    status: 409,
    description: 'Caja cerrada o modificada concurrentemente.',
  })
  @UsePipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
    }),
  )
  async close(@Req() request: Request, @Body() body: CloseCashDto) {
    return this.cash.close(
      readSessionToken(request.headers.cookie),
      body.sessionId,
      body.actualAmount,
    );
  }

  @Get('abierta')
  @Header('Cache-Control', 'no-store')
  @ApiCookieAuth('md_session')
  @ApiOperation({
    summary: 'Consultar caja abierta',
    description:
      'Consulta si existe una sesión de caja abierta. Requiere autenticación.',
  })
  @ApiResponse({
    status: 200,
    description: 'Consulta realizada correctamente.',
  })
  @ApiResponse({ status: 401, description: 'Sesión inválida o expirada.' })
  async getOpen(@Req() request: Request) {
    const token = readSessionToken(request.headers.cookie);

    return this.cash.getOpen(token);
  }

  @Post('abrir')
  @ApiCookieAuth('md_session')
  @ApiOperation({
    summary: 'Abrir caja',
    description:
      'Registra una nueva sesión de caja con el monto inicial indicado.',
  })
  @ApiBody({ type: OpenCashDto })
  @ApiResponse({ status: 201, description: 'Caja abierta exitosamente.' })
  @ApiResponse({ status: 400, description: 'Monto inicial inválido.' })
  @ApiResponse({ status: 401, description: 'Sesión inválida o expirada.' })
  @ApiResponse({ status: 409, description: 'Ya existe una caja abierta.' })
  async open(@Req() request: Request, @Body() body: OpenCashDto) {
    const token = readSessionToken(request.headers.cookie);

    return this.cash.open(token, body?.initialAmount);
  }
}
