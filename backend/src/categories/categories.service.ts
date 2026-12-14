import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { AuthService } from '../auth/auth.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

import type { CategoryResponseDto } from './dto/category-response.dto.js';

@Injectable()
export class CategoriesService {
  constructor(private readonly prisma: PrismaService, private readonly auth: AuthService) {}

  async list(
    token: string | undefined,
  ): Promise<CategoryResponseDto[]> {
    await this.auth.validateSession(token);

    const categories = await this.prisma.category.findMany({
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        name: true,
      },
    });

    return categories;
  }

  // Crear una categoría nueva (RN-12). El nombre no se puede repetir,
  // sin importar mayúsculas o minúsculas.
  async create(
    token: string | undefined,
    rawName: unknown,
  ): Promise<CategoryResponseDto> {
    await this.auth.validateSession(token);

    const name = typeof rawName === 'string' ? rawName.trim().replace(/\s+/g, ' ') : '';

    if (name.length < 2 || name.length > 50) {
      throw new BadRequestException({
        success: false,
        message: 'El nombre de la categoría debe tener entre 2 y 50 caracteres.',
      });
    }

    const existing = await this.prisma.category.findFirst({
      where: { name: { equals: name, mode: 'insensitive' } },
      select: { name: true },
    });

    if (existing) {
      throw new ConflictException({
        success: false,
        message: `Ya existe la categoría "${existing.name}".`,
      });
    }

    try {
      return await this.prisma.category.create({
        data: { name },
        select: { id: true, name: true },
      });
    } catch (error) {
      // Dos personas creando la misma categoría al mismo tiempo.
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') {
        throw new ConflictException({
          success: false,
          message: `Ya existe la categoría "${name}".`,
        });
      }
      throw error;
    }
  }
}