import { ApiTags } from '@nestjs/swagger';
import {
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { InventoryService } from '../services/inventory.service';
import {
  CreateInventoryItemDto,
  QueryInventoryDto,
  SetStockDto,
  UpdateInventoryItemDto,
} from '../dto/inventory-item.dto';
import {
  CreateInventoryCategoryDto,
  QueryInventoryCategoryDto,
  UpdateInventoryCategoryDto,
} from '../dto/inventory-category.dto';
import {
  CreateReasonCategoryDto,
  CreateStockAdjustmentDto,
  QueryMovementDto,
  QueryStockAdjustmentDto,
  UpdateReasonCategoryDto,
} from '../dto/stock-adjustment.dto';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { Permissions } from '../../../common/decorators/permissions.decorator';
import { User } from '../../user/user.entity';
import {
  isTenantWideUser,
  resolveEffectiveOutletId,
} from '../../../common/utils/outlet-scoping.util';

@ApiTags('Inventory')
@Controller('inventory')
export class InventoryController {
  constructor(private readonly inventoryService: InventoryService) {}

  // ==========================================
  // INVENTORY CATEGORIES
  // ==========================================

  @Get('categories')
  @Permissions('inventory.read')
  async findAllCategories(
    @CurrentUser() user: User,
    @Query() query: QueryInventoryCategoryDto,
  ) {
    const result = await this.inventoryService.findAllCategories(
      user.tenantId,
      query,
    );
    return {
      success: true,
      message: 'Inventory categories retrieved successfully',
      ...result,
    };
  }

  @Get('categories/:id')
  @Permissions('inventory.read')
  async findCategoryById(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    const data = await this.inventoryService.findCategoryById(
      user.tenantId,
      id,
    );
    return {
      success: true,
      message: 'Inventory category retrieved successfully',
      data,
    };
  }

  @Post('categories')
  @Permissions('inventory.create')
  async createCategory(
    @CurrentUser() user: User,
    @Body() dto: CreateInventoryCategoryDto,
  ) {
    const data = await this.inventoryService.createCategory(user.tenantId, dto);
    return {
      success: true,
      message: 'Inventory category created successfully',
      data,
    };
  }

  @Put('categories/:id')
  @Permissions('inventory.update')
  async updateCategory(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateInventoryCategoryDto,
  ) {
    const data = await this.inventoryService.updateCategory(
      user.tenantId,
      id,
      dto,
    );
    return {
      success: true,
      message: 'Inventory category updated successfully',
      data,
    };
  }

  @Delete('categories/:id')
  @Permissions('inventory.delete')
  async deleteCategory(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    const result = await this.inventoryService.deleteCategory(
      user.tenantId,
      id,
    );
    return result;
  }

  // ==========================================
  // INVENTORY ITEMS & MOVEMENTS
  // ==========================================

  @Get()
  @Permissions('inventory.read')
  async findAll(@CurrentUser() user: User, @Query() query: QueryInventoryDto) {
    const effectiveOutletId = resolveEffectiveOutletId(user, query.outletId);
    const result = await this.inventoryService.findAll(user.tenantId, {
      ...query,
      outletId: effectiveOutletId,
    });
    return {
      success: true,
      message: 'Inventory items retrieved successfully',
      ...result,
    };
  }

  @Get('movements')
  @Permissions('inventory.read')
  async findMovements(
    @CurrentUser() user: User,
    @Query() query: QueryMovementDto,
  ) {
    const effectiveOutletId = resolveEffectiveOutletId(user, query.outletId);
    const result = await this.inventoryService.findMovements(user.tenantId, {
      ...query,
      outletId: effectiveOutletId,
    });
    return {
      success: true,
      message: 'Inventory movements retrieved successfully',
      ...result,
    };
  }

  @Get('reason-categories')
  @Permissions('inventory.read')
  async findAllReasonCategories(
    @CurrentUser() user: User,
    @Query('type') type?: string,
  ) {
    const data = await this.inventoryService.findAllReasonCategories(
      user.tenantId,
      type,
    );
    return {
      success: true,
      message: 'Reason categories retrieved successfully',
      data,
    };
  }

  @Post('reason-categories')
  @Permissions('inventory.create')
  async createReasonCategory(
    @CurrentUser() user: User,
    @Body() dto: CreateReasonCategoryDto,
  ) {
    const data = await this.inventoryService.createReasonCategory(
      user.tenantId,
      dto,
    );
    return {
      success: true,
      message: 'Reason category created successfully',
      data,
    };
  }

  @Put('reason-categories/:id')
  @Permissions('inventory.update')
  async updateReasonCategory(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateReasonCategoryDto,
  ) {
    const data = await this.inventoryService.updateReasonCategory(
      user.tenantId,
      id,
      dto,
    );
    return {
      success: true,
      message: 'Reason category updated successfully',
      data,
    };
  }

  @Delete('reason-categories/:id')
  @Permissions('inventory.delete')
  async deleteReasonCategory(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    const data = await this.inventoryService.deleteReasonCategory(
      user.tenantId,
      id,
    );
    return {
      success: true,
      message: 'Reason category deleted successfully',
      data,
    };
  }

  // ==========================================
  // STOCK ADJUSTMENTS
  // ==========================================

  @Get('adjustments')
  @Permissions('inventory.read', 'inventory.adjust')
  async findAllAdjustments(
    @CurrentUser() user: User,
    @Query() query: QueryStockAdjustmentDto,
  ) {
    const effectiveOutletId = resolveEffectiveOutletId(user, query.outletId);
    const result = await this.inventoryService.findAllAdjustments(
      user.tenantId,
      {
        ...query,
        outletId: effectiveOutletId,
      },
    );
    return {
      success: true,
      message: 'Stock adjustments retrieved successfully',
      ...result,
    };
  }

  @Get('adjustments/:id')
  @Permissions('inventory.read', 'inventory.adjust')
  async findAdjustmentById(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    const data = await this.inventoryService.findAdjustmentById(
      user.tenantId,
      id,
    );
    if (!isTenantWideUser(user)) {
      const permitted = new Set<string>();
      if (user.outletId) permitted.add(user.outletId);
      if (user.assignedOutlets) {
        user.assignedOutlets.forEach((o) => permitted.add(o.id));
      }
      if (data.outletId && !permitted.has(data.outletId)) {
        throw new NotFoundException({
          success: false,
          message: 'Stock adjustment not found',
          code: 'STOCK_ADJUSTMENT_NOT_FOUND',
        });
      }
    }
    return {
      success: true,
      message: 'Stock adjustment retrieved successfully',
      data,
    };
  }

  @Post('adjustments')
  @Permissions('inventory.adjust')
  async createAdjustment(
    @CurrentUser() user: User,
    @Body() dto: CreateStockAdjustmentDto,
  ) {
    const effectiveOutletId = dto.outletId ?? user.outletId ?? '';
    const data = await this.inventoryService.createAdjustment(
      user.tenantId,
      user.id,
      effectiveOutletId,
      dto,
    );
    return {
      success: true,
      message: 'Stock adjustment completed successfully',
      data,
    };
  }

  @Post('adjustments/upload-proof')
  @Permissions('inventory.adjust')
  @UseInterceptors(FileInterceptor('file'))
  async uploadAdjustmentProof(
    @CurrentUser() user: User,
    @UploadedFile() file: Express.Multer.File,
  ) {
    const data = await this.inventoryService.uploadAdjustmentProof(
      user.tenantId,
      file,
    );
    return {
      success: true,
      message: 'Adjustment proof image uploaded successfully',
      data,
    };
  }

  @Get([':id', 'items/:id'])
  @Permissions('inventory.read')
  async findById(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Query('outletId') outletId?: string,
  ) {
    const effectiveOutletId = outletId ?? user.outletId ?? undefined;
    const data = await this.inventoryService.findById(
      user.tenantId,
      id,
      effectiveOutletId,
    );
    return {
      success: true,
      message: 'Inventory item retrieved successfully',
      data,
    };
  }

  @Post(['', 'items'])
  @Permissions('inventory.create')
  async create(@CurrentUser() user: User, @Body() dto: CreateInventoryItemDto) {
    const data = await this.inventoryService.create(user.tenantId, dto);
    return {
      success: true,
      message: 'Inventory item created successfully',
      data,
    };
  }

  @Put([':id', 'items/:id'])
  @Permissions('inventory.update')
  async update(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateInventoryItemDto,
  ) {
    const data = await this.inventoryService.update(user.tenantId, id, dto);
    return {
      success: true,
      message: 'Inventory item updated successfully',
      data,
    };
  }

  @Delete([':id', 'items/:id'])
  @Permissions('inventory.delete')
  async delete(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    const data = await this.inventoryService.delete(user.tenantId, id, user.id);
    return {
      success: true,
      message: 'Inventory item deleted successfully',
      data,
    };
  }

  @Post([':id/stocks', 'items/:id/stocks'])
  @Permissions('inventory.adjust')
  async setStock(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetStockDto,
  ) {
    const data = await this.inventoryService.setStock(user.tenantId, id, dto);
    return {
      success: true,
      message: 'Inventory stock updated successfully',
      data,
    };
  }
}
