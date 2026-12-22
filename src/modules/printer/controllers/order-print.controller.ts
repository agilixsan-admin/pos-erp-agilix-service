import { ApiTags } from '@nestjs/swagger';
import { Body, Controller, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { PrinterService } from '../services/printer.service';
import { DispatchOrderDto, PrintOrderDto } from '../dto/printer.dto';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import {
  Permissions,
  PermissionsAny,
} from '../../../common/decorators/permissions.decorator';
import { User } from '../../user/user.entity';

@ApiTags('Orders')
@Controller('orders')
export class OrderPrintController {
  constructor(private readonly printerService: PrinterService) {}

  @Post(':id/print')
  @PermissionsAny('order.read', 'order.create')
  async printOrder(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PrintOrderDto,
  ) {
    const data = await this.printerService.printOrder(
      user.tenantId,
      id,
      dto,
      user.id,
      user.name || user.email,
    );

    return {
      success: true,
      message: 'Bill print job processed successfully',
      data,
    };
  }

  @Post(':id/dispatch')
  @PermissionsAny('order.read', 'order.create')
  async dispatchOrder(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DispatchOrderDto,
  ) {
    const data = await this.printerService.dispatchOrder(
      user.tenantId,
      id,
      dto,
      user.id,
      user.name || user.email,
    );

    return {
      success: true,
      message: 'Order tickets dispatched successfully',
      data,
    };
  }
}
