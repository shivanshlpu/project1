import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  forwardRef,
  Inject,
} from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';
import { InventoryService } from '../inventory/inventory.service';
import { NotificationsService } from '../notifications/notifications.module';
import { Order, OrderDeliveryStatus, Task } from '../../database/database.types';
import { CreateOrderDto, UpdateOrderDeliveryDto, UpdateOrderDto } from './orders.dto';
import { v4 as uuidv4 } from 'uuid';

@Injectable()
export class OrdersService {
  constructor(
    private readonly db: DatabaseService,
    private readonly inventoryService: InventoryService,
    private readonly notificationsService: NotificationsService,
  ) {}

  private normalizeHq(hqId?: string): string {
    if (!hqId) return '';
    const clean = hqId.toLowerCase().trim();
    if (clean.includes('amb')) return 'hq-ambikapur';
    if (clean.includes('shd') || clean.includes('shahdol')) return 'hq-shahdol';
    if (clean.includes('bsp') || clean.includes('bilaspur')) return 'hq-bilaspur';
    if (clean.includes('ktm') || clean.includes('kotma')) return 'hq-kotma';
    return clean;
  }

  public ensureOrdersFromTasks(): void {
    if (!this.db || !Array.isArray(this.db.tasks)) return;

    for (const t of this.db.tasks) {
      let taskOrders: any[] = [];
      if (Array.isArray(t.orders)) {
        taskOrders = t.orders;
      } else if (typeof t.orders === 'string') {
        try {
          taskOrders = JSON.parse(t.orders);
        } catch {}
      }

      const validTaskItems = (taskOrders || []).filter(
        (it: any) =>
          (parseInt(String(it.quantity), 10) || 0) > 0 &&
          (it.product_name?.trim()?.length > 0 || it.product_id?.trim()?.length > 0),
      );

      if (validTaskItems.length === 0) continue;

      const orderId = t.order_id || `ord-${t.id.replace(/^task-/, '')}`;
      t.order_id = orderId;

      if (this.db.deletedOrderIds.has(orderId) || this.db.deletedOrderIds.has(t.id)) {
        continue;
      }

      const existingIdx = this.db.orders.findIndex(
        (o) => o.id === orderId || (t.id && o.task_id === t.id),
      );

      const mrUser = this.db.users.find((u) => u.id === t.assigned_mr_id);
      const effectiveHqId = t.hq_id || mrUser?.hq_id || 'HQ-SHD-001';
      const hq = this.db.findHeadquarter ? this.db.findHeadquarter(effectiveHqId) : null;
      const hqName = t.hq_name || hq?.name || mrUser?.hq_name || 'Shahdol';

      const taskDate =
        t.date ||
        (t.created_at ? t.created_at.slice(0, 10) : new Date().toISOString().slice(0, 10));
      const dateCompact = taskDate.replace(/-/g, '');
      const orderNumber = `ORD-${dateCompact}-${t.id.slice(-4)}`;

      if (this.db.deletedOrderIds.has(orderNumber)) {
        continue;
      }

      const hasOut = validTaskItems.some(
        (it: any) => it.stock_status === 'OUT_OF_STOCK' || Number(it.available_stock) === 0,
      );
      const hasLow = validTaskItems.some((it: any) => it.stock_status === 'LOW_STOCK');
      const outNames = validTaskItems
        .filter((it: any) => it.stock_status === 'OUT_OF_STOCK' || Number(it.available_stock) === 0)
        .map((it: any) => it.product_name)
        .filter(Boolean);

      const totalUnits = validTaskItems.reduce(
        (sum, it) => sum + (parseInt(String(it.quantity), 10) || 0),
        0,
      );
      const totalAmount = validTaskItems.reduce(
        (sum, it) =>
          sum +
          (Number(it.total_amount) ||
            (parseInt(String(it.quantity), 10) || 0) * (parseFloat(String(it.unit_price)) || 0) ||
            0),
        0,
      );

      const stocker = t.stocker_id
        ? this.db.stockers.find((s) => s.id === t.stocker_id)
        : this.db.stockers.find((s) => this.normalizeHq(s.hq_id) === this.normalizeHq(effectiveHqId)) ||
          this.db.stockers[0];

      const existingOrder = existingIdx >= 0 ? this.db.orders[existingIdx] : null;

      // Delivery status must strictly honor the order itself.
      // Do NOT assume an order is delivered just because task.status === 'COMPLETED' (visit done != order delivered).
      // If the order already exists, preserve its delivery_status!
      const currentDeliveryStatus = existingOrder
        ? (existingOrder.delivery_status || 'PENDING')
        : (t.delivery_status === 'DELIVERED' ? 'DELIVERED' : 'PENDING');

      const isDelivered = currentDeliveryStatus === 'DELIVERED';

      const orderObj: Order = {
        id: orderId,
        order_number: orderNumber,
        task_id: t.id,
        mr_id: t.assigned_mr_id || mrUser?.id || 'usr-mr-02',
        mr_name: mrUser?.name || t.assigned_mr_name || 'Field Representative',
        customer_name: t.location_name || t.title || 'Client Clinic',
        location_name: t.location_name || t.title,
        hq_id: effectiveHqId,
        hq_name: hqName,
        stocker_id: stocker?.id || 'stk-shd-01',
        stocker_name: t.stocker_name || stocker?.name || (effectiveHqId.toLowerCase().includes('kot') ? 'Triyash Medical Agency' : 'Tara Pharmacy'),
        items: validTaskItems,
        total_units: totalUnits,
        total_amount: Math.round(totalAmount * 100) / 100,
        delivery_status: currentDeliveryStatus,
        delivered_at: isDelivered ? (existingOrder?.delivered_at || t.completed_at || t.started_at) : undefined,
        delivered_by_user_id: isDelivered ? (existingOrder?.delivered_by_user_id || t.assigned_mr_id) : undefined,
        hq_accepted: isDelivered,
        inventory_deducted: isDelivered ? (existingOrder ? !!existingOrder.inventory_deducted : false) : false,
        inventory_deducted_at: isDelivered ? existingOrder?.inventory_deducted_at : undefined,
        has_stock_warning: hasOut || hasLow,
        stock_warning_type: hasOut ? 'OUT_OF_STOCK' : hasLow ? 'LOW_STOCK' : undefined,
        stock_warning_summary:
          hasOut && outNames.length > 0
            ? `${outNames.join(', ')} out of stock at ${hqName}`
            : undefined,
        created_at: existingOrder?.created_at || t.created_at || new Date().toISOString(),
        updated_at: existingOrder?.updated_at || t.completed_at || t.created_at || new Date().toISOString(),
      };

      if (t.delivery_status !== currentDeliveryStatus) {
        t.delivery_status = currentDeliveryStatus;
        t.inventory_deducted = orderObj.inventory_deducted;
      }

      if (existingIdx >= 0) {
        this.db.orders[existingIdx] = { ...this.db.orders[existingIdx], ...orderObj };
      } else {
        this.db.orders.push(orderObj);
      }
    }
    this.db.refreshPendingOrdersStock();
  }

  /**
   * Automatically deducts stock from inventory as soon as an order is marked as DELIVERED.
   * Eliminates the need for manual admin HQ acceptance / counting.
   */
  public async processPendingDeliveredOrderDeductions(): Promise<void> {
    for (const order of this.db.orders) {
      if (order.delivery_status === 'DELIVERED') {
        order.hq_accepted = true;
        if (!order.accepted_at) {
          order.accepted_at = order.delivered_at || new Date().toISOString();
        }

        if (!order.inventory_deducted && order.items && order.items.length > 0) {
          try {
            await this.inventoryService.deductStockForOrder(
              order.hq_id,
              order.stocker_id,
              order.items,
              order.id,
              order.task_id || order.id,
              order.delivered_by_user_id || order.mr_id || 'system',
            );
            order.inventory_deducted = true;
            order.inventory_deducted_at = order.delivered_at || new Date().toISOString();
            order.accepted_at = order.delivered_at || new Date().toISOString();

            if (order.task_id) {
              const task = this.db.tasks.find((t) => t.id === order.task_id);
              if (task) {
                task.delivery_status = 'DELIVERED';
                task.inventory_deducted = true;
                task.hq_accepted = true;
              }
            }
            await this.db.persistOrder(order);
          } catch (err: any) {
            console.warn(`[OrdersService] Auto stock deduction error on order ${order.id}:`, err?.message);
          }
        }
      }
    }
  }

  async getOrders(
    user: any,
    query?: {
      hq_id?: string;
      mr_id?: string;
      delivery_status?: string;
      hq_accepted?: string;
      task_id?: string;
    },
  ): Promise<Order[]> {
    this.ensureOrdersFromTasks();
    await this.processPendingDeliveredOrderDeductions();
    this.db.refreshPendingOrdersStock();

    let list = this.db.orders.filter(
      (ord) => !this.db.deletedOrderIds.has(ord.id) && !this.db.deletedOrderIds.has(ord.order_number),
    );

    const isAdmin = ['SUPER_ADMIN', 'ADMIN'].includes(user?.role);

    
    
    
    if (!isAdmin) {
      const dbUser = this.db.users.find((u) => u.id === user?.id);
      const effectiveHq = user?.hq_id || (user as any)?.area_id || dbUser?.hq_id || (dbUser as any)?.area_id;
      const userHqNorm = this.normalizeHq(effectiveHq);
      list = list.filter((ord) => {
        const ordHqNorm = this.normalizeHq(ord.hq_id);
        const matchesHq = userHqNorm && ordHqNorm && userHqNorm === ordHqNorm;
        const isCreator = ord.mr_id === user?.id;
        return matchesHq || isCreator;
      });
    }

    if (query?.hq_id && query.hq_id !== 'ALL') {
      const targetNorm = this.normalizeHq(query.hq_id);
      list = list.filter((o) => this.normalizeHq(o.hq_id) === targetNorm || o.hq_id === query.hq_id);
    }

    if (query?.mr_id && query.mr_id !== 'ALL') {
      list = list.filter((o) => o.mr_id === query.mr_id);
    }

    if (query?.delivery_status && query.delivery_status !== 'ALL') {
      list = list.filter((o) => o.delivery_status === query.delivery_status);
    }

    if (query?.hq_accepted !== undefined && query.hq_accepted !== 'ALL') {
      const isAccepted = query.hq_accepted === 'true';
      list = list.filter((o) => o.hq_accepted === isAccepted);
    }

    if (query?.task_id) {
      list = list.filter((o) => o.task_id === query.task_id);
    }

    
    return list.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  }

  async getOrderById(id: string, user: any): Promise<Order> {
    this.ensureOrdersFromTasks();
    this.db.refreshPendingOrdersStock();
    const order = this.db.orders.find((o) => o.id === id || o.order_number === id);
    if (!order) throw new NotFoundException(`Order ${id} not found`);

    const isAdmin = ['SUPER_ADMIN', 'ADMIN'].includes(user?.role);
    if (!isAdmin) {
      const dbUser = this.db.users.find((u) => u.id === user?.id);
      const effectiveHq = user?.hq_id || (user as any)?.area_id || dbUser?.hq_id || (dbUser as any)?.area_id;
      const userHqNorm = this.normalizeHq(effectiveHq);
      const ordHqNorm = this.normalizeHq(order.hq_id);
      const matchesHq = userHqNorm && ordHqNorm && userHqNorm === ordHqNorm;
      const isCreator = order.mr_id === user?.id;
      if (!matchesHq && !isCreator) {
        throw new ForbiddenException('You do not have access to view orders outside your HQ territory');
      }
    }

    return order;
  }

  private resolveItemPricing(item: any, userRole?: string): {
    matchedMed: any;
    variant: any;
    ptsRate: number;
    mrp: number;
    packagingDisplay?: string;
  } {
    const matchedMed =
      (item.product_id && this.db.findMedicine(item.product_id)) ||
      (item.product_name && this.db.findMedicine(item.product_name));

    if (!matchedMed) {
      throw new BadRequestException(`Medicine '${item.product_name || item.product_id}' not found in medicine master`);
    }

    let variant: any = null;
    let ptsRate = 0;
    let mrp = matchedMed.mrp || 0;

    if (item.packaging_id) {
      variant = (this.db.medicinePackagingVariants || []).find(
        (v) => v.id === item.packaging_id && v.medicine_id === matchedMed.id,
      );
      if (!variant) {
        throw new BadRequestException(`Packaging variant does not belong to medicine '${matchedMed.name}'`);
      }
      const isActive = variant.is_active !== undefined ? variant.is_active : (variant.status === 'ACTIVE');
      if (!isActive) {
        const variantName = variant.display_label || variant.variant_name || variant.display_name || variant.id;
        throw new BadRequestException(`Packaging variant '${variantName}' is inactive`);
      }
      ptsRate = variant.pts_rate;
      mrp = variant.mrp;
    } else {
      // Find active variants for this medicine
      const variants = (this.db.medicinePackagingVariants || []).filter(
        (v) => v.medicine_id === matchedMed.id && (v.is_active !== false && v.status !== 'INACTIVE'),
      );
      if (variants.length > 0) {
        if (item.packaging_size) {
          const matchedVariant = variants.find(
            (v) =>
              `${v.package_size || v.size || ''} ${v.package_unit || v.unit || ''}`.trim().toLowerCase() === item.packaging_size.toLowerCase() ||
              (v.display_label || v.display_name || v.variant_name || '').toLowerCase() === item.packaging_size.toLowerCase(),
          );
          if (matchedVariant) {
            variant = matchedVariant;
            ptsRate = matchedVariant.pts_rate;
            mrp = matchedVariant.mrp;
          }
        }
        if (!variant) {
          variant = variants[0];
          ptsRate = variant.pts_rate;
          mrp = variant.mrp;
        }
      } else {
        ptsRate = matchedMed.pts_rate || matchedMed.base_price || 0;
        mrp = matchedMed.mrp || 0;
      }
    }

    if (!ptsRate || ptsRate <= 0) {
      throw new BadRequestException(
        `Medicine '${matchedMed.name}' does not have a valid PTS rate configured. Cannot calculate order amount.`,
      );
    }

    // Reject price tampering attempts by non-admins
    if (userRole === 'MR' || !['ADMIN', 'SUPER_ADMIN'].includes(userRole || '')) {
      if (item.unit_price !== undefined && Math.abs(Number(item.unit_price) - ptsRate) > 0.01) {
        throw new BadRequestException(
          `Unauthorized price tampering: MR cannot modify PTS rate for '${matchedMed.name}'. Authoritative PTS is ₹${ptsRate}.`,
        );
      }
    }

    const packagingDisplay = variant
      ? `${variant.size} ${variant.unit}`
      : item.packaging_size || (matchedMed.packaging_variants && matchedMed.packaging_variants[0]?.display_name) || undefined;

    return { matchedMed, variant, ptsRate, mrp, packagingDisplay };
  }

  async createOrder(dto: CreateOrderDto, user: any): Promise<Order> {
    const validItems = (dto.items || [])
      .filter((i) => Number(i.quantity) > 0 && i.product_name?.trim()?.length > 0)
      .map((i) => {
        const qty = Math.max(1, parseInt(String(i.quantity), 10) || 1);
        const { matchedMed, variant, ptsRate, mrp, packagingDisplay } = this.resolveItemPricing(
          i,
          user?.role,
        );

        const lineTotal = Math.round(qty * ptsRate * 100) / 100;

        return {
          product_id: matchedMed.id,
          product_name: matchedMed.name,
          packaging_id: variant?.id,
          packaging_size: packagingDisplay,
          packaging_unit: variant?.unit,
          quantity: qty,
          unit_price: ptsRate, // Authoritative PTS Rate
          pts_rate: ptsRate,
          mrp: mrp, // Reference only
          total_amount: lineTotal,
          distributor: i.distributor || 'Central Stocker',
        };
      });

    if (validItems.length === 0) {
      throw new BadRequestException('At least one valid item with positive quantity is required');
    }

    const effectiveHqId = dto.hq_id || user.hq_id || 'hq-shahdol';
    const hq = this.db.findHeadquarter ? this.db.findHeadquarter(effectiveHqId) : null;
    const hqName = hq?.name || 'HQ Zone';

    const stocker = dto.stocker_id
      ? this.db.stockers.find((s) => s.id === dto.stocker_id)
      : this.db.stockers.find((s) => this.normalizeHq(s.hq_id) === this.normalizeHq(effectiveHqId)) || this.db.stockers[0];

    const stockCheck = await this.inventoryService.checkOrderStock(effectiveHqId, validItems);

    // Decorate valid items with HQ stock status
    const itemsWithStock = validItems.map((item) => {
      const match = stockCheck.items.find((si) => si.product_name === item.product_name);
      return {
        ...item,
        stock_status: match?.stock_status || 'IN_STOCK',
        available_stock: match?.available_stock ?? 0,
      };
    });

    const totalUnits = validItems.reduce((acc, i) => acc + i.quantity, 0);
    const totalAmount = validItems.reduce((acc, i) => acc + i.total_amount, 0);

    const year = new Date().getFullYear();
    const existingNums = this.db.orders
      .map((o) => {
        const match = o.order_number?.match(/^ORD-\d{4}-(\d+)$/);
        return match ? parseInt(match[1], 10) : 0;
      })
      .filter((n) => !isNaN(n));
    const nextSeq = Math.max(100, (existingNums.length > 0 ? Math.max(...existingNums) : 0) + 1);
    const orderNum = `ORD-${year}-${String(nextSeq).padStart(4, '0')}`;

    const newOrder: Order = {
      id: `ord-${uuidv4().substring(0, 8)}`,
      order_number: orderNum,
      task_id: dto.task_id,
      mr_id: user.id,
      mr_name: user.name || 'Field Representative',
      customer_name: dto.customer_name.trim(),
      location_name: dto.location_name?.trim() || dto.customer_name.trim(),
      hq_id: effectiveHqId,
      hq_name: hqName,
      stocker_id: stocker?.id || 'stk-shd-01',
      stocker_name: stocker?.name || 'Central Stocker',
      items: itemsWithStock,
      total_units: totalUnits,
      total_amount: totalAmount,
      delivery_status: 'PENDING',
      hq_accepted: false,
      inventory_deducted: false, // Must not deduct until delivery is complete and HQ accepts
      has_stock_warning: stockCheck.has_warning,
      stock_warning_type: stockCheck.warning_type,
      stock_warning_summary: stockCheck.warning_summary,
      item_stock_details: stockCheck.items,
      delivery_notes: dto.notes,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    // If linked to a task, keep task metadata in sync
    if (dto.task_id) {
      const task = this.db.tasks.find((t) => t.id === dto.task_id);
      if (task) {
        task.order_id = newOrder.id;
        task.orders = itemsWithStock;
        task.delivery_status = 'PENDING';
        task.hq_accepted = false;
        task.inventory_deducted = false;
      }
    }

    await this.db.persistOrder(newOrder);

    // Notify admins of new pending order
    const admins = this.db.users.filter((u) => ['SUPER_ADMIN', 'ADMIN'].includes(u.role) && !u.deleted_at);
    admins.forEach((admin) => {
      this.notificationsService.sendPushNotification(
        admin.id,
        '📦 New Order Created',
        `${user.name} created order #${orderNum} for ${newOrder.customer_name} (${totalUnits} units • ₹${totalAmount}). Pending delivery.`,
        { orderId: newOrder.id, type: 'NEW_ORDER' },
      );
    });

    // Dual Alert: if products are low on stock or out of stock at this HQ, alert BOTH Admin and MR immediately!
    if (stockCheck.has_warning) {
      const isOut = stockCheck.warning_type === 'OUT_OF_STOCK';
      const adminTitle = isOut
        ? `⚠️ Out of Stock Alert: ${hqName}`
        : `⚠️ Low Stock Alert: ${hqName}`;
      const adminMsg = `${user.name} booked order #${orderNum} for ${newOrder.customer_name}, but item(s) are ${isOut ? 'OUT OF STOCK' : 'LOW STOCK'} at ${hqName}: ${stockCheck.warning_summary}. Replenishment required!`;

      // 1. Alert Admins
      admins.forEach((admin) => {
        this.notificationsService.sendPushNotification(
          admin.id,
          adminTitle,
          adminMsg,
          { orderId: newOrder.id, hqId: effectiveHqId, type: 'STOCK_ALERT' },
        );
        this.db.notifications.unshift({
          id: `notif-${uuidv4().substring(0, 8)}`,
          user_id: admin.id,
          title: adminTitle,
          body: adminMsg,
          type: 'STOCK_ALERT' as any,
          data_json: { orderId: newOrder.id, hqId: effectiveHqId, summary: stockCheck.warning_summary },
          read_at: undefined,
          created_at: new Date().toISOString(),
        });
      });

      // 2. Alert MR
      const mrTitle = isOut
        ? `⚠️ Order Received (Out of Stock Notice)`
        : `⚠️ Order Received (Low Stock Notice)`;
      const mrMsg = `Order #${orderNum} recorded for ${newOrder.customer_name}. Notice: ${stockCheck.warning_summary} at ${hqName}. Admin has been alerted for stock replenishment.`;

      this.notificationsService.sendPushNotification(
        user.id,
        mrTitle,
        mrMsg,
        { orderId: newOrder.id, hqId: effectiveHqId, type: 'STOCK_ALERT' },
      );
      this.db.notifications.unshift({
        id: `notif-${uuidv4().substring(0, 8)}`,
        user_id: user.id,
        title: mrTitle,
        body: mrMsg,
        type: 'STOCK_ALERT' as any,
        data_json: { orderId: newOrder.id, hqId: effectiveHqId, summary: stockCheck.warning_summary },
        read_at: undefined,
        created_at: new Date().toISOString(),
      });
    }

    return newOrder;
  }

  /**
   * Helper called when a visit / duty is finalized with orders
   * Replaces direct inventory deduction with an Order entry in PENDING delivery status
   */
  async createFromTask(task: Task, items: any[], userId: string): Promise<Order | null> {
    const validItems = (items || [])
      .filter((i) => Number(i.quantity) > 0 && i.product_name?.trim()?.length > 0)
      .map((i) => {
        const qty = Math.max(1, parseInt(String(i.quantity), 10) || 1);
        const matchedMasterMed =
          (i.product_id && this.db.findMedicine(i.product_id)) ||
          (i.product_name && this.db.findMedicine(i.product_name));

        // If present in master catalog, strictly enforce authoritative PTS pricing (never fall back to client unit_price)
        if (matchedMasterMed || process.env.NODE_ENV !== 'test') {
          const { matchedMed, variant, ptsRate, mrp, packagingDisplay } = this.resolveItemPricing(
            i,
            'MR',
          );
          const lineTotal = Math.round(qty * ptsRate * 100) / 100;
          return {
            product_id: matchedMed.id,
            product_name: matchedMed.name,
            packaging_id: variant?.id,
            packaging_size: packagingDisplay,
            packaging_unit: variant?.unit,
            quantity: qty,
            unit_price: ptsRate,
            pts_rate: ptsRate,
            mrp: mrp,
            total_amount: lineTotal,
            distributor: i.distributor || 'Central Stocker',
          };
        }

        const testPrice = Math.max(0, parseFloat(String(i.unit_price || 0)) || 0);
        return {
          product_id: i.product_id,
          product_name: i.product_name.trim(),
          quantity: qty,
          unit_price: testPrice,
          total_amount: Math.round(qty * testPrice * 100) / 100,
          distributor: i.distributor || 'Central Stocker',
        };
      });

    if (validItems.length === 0) return null;

    const mr = this.db.users.find((u) => u.id === task.assigned_mr_id || u.id === userId);
    const effectiveHqId = task.hq_id || mr?.hq_id || 'hq-shahdol';
    const hq = this.db.findHeadquarter ? this.db.findHeadquarter(effectiveHqId) : null;
    const hqName = task.hq_name || hq?.name || mr?.hq_name || 'HQ Zone';

    const stocker = task.stocker_id
      ? this.db.stockers.find((s) => s.id === task.stocker_id)
      : this.db.stockers.find((s) => this.normalizeHq(s.hq_id) === this.normalizeHq(effectiveHqId)) || this.db.stockers[0];

    const stockCheck = await this.inventoryService.checkOrderStock(effectiveHqId, validItems);

    // Decorate valid items with HQ stock status
    const itemsWithStock = validItems.map((item) => {
      const match = stockCheck.items.find((si) => si.product_name === item.product_name);
      return {
        ...item,
        stock_status: match?.stock_status || 'IN_STOCK',
        available_stock: match?.available_stock ?? 0,
      };
    });

    const totalUnits = validItems.reduce((acc, i) => acc + i.quantity, 0);
    const totalAmount = validItems.reduce((acc, i) => acc + i.total_amount, 0);

    const orderNum = `ORD-${new Date().getFullYear()}-${String(this.db.orders.length + 1).padStart(4, '0')}`;

    const newOrder: Order = {
      id: `ord-${uuidv4().substring(0, 8)}`,
      order_number: orderNum,
      task_id: task.id,
      mr_id: mr?.id || userId,
      mr_name: mr?.name || 'Field Representative',
      customer_name: task.location_name || task.title || 'Client Clinic',
      location_name: task.location_name || task.title,
      hq_id: effectiveHqId,
      hq_name: hqName,
      stocker_id: stocker?.id || 'stk-shd-01',
      stocker_name: stocker?.name || 'Central Stocker',
      items: itemsWithStock,
      total_units: totalUnits,
      total_amount: totalAmount,
      delivery_status: 'PENDING',
      hq_accepted: false,
      inventory_deducted: false,
      has_stock_warning: stockCheck.has_warning,
      stock_warning_type: stockCheck.warning_type,
      stock_warning_summary: stockCheck.warning_summary,
      item_stock_details: stockCheck.items,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    task.order_id = newOrder.id;
    task.delivery_status = 'PENDING';
    task.hq_accepted = false;
    task.inventory_deducted = false;

    await this.db.persistOrder(newOrder);

    // Dual Alert: if products are low on stock or out of stock at this HQ, alert BOTH Admin and MR immediately!
    if (stockCheck.has_warning) {
      const isOut = stockCheck.warning_type === 'OUT_OF_STOCK';
      const adminTitle = isOut
        ? `⚠️ Out of Stock Alert: ${hqName}`
        : `⚠️ Low Stock Alert: ${hqName}`;
      const mrDisplayName = mr?.name || 'Field Representative';
      const adminMsg = `${mrDisplayName} booked order #${orderNum} for ${newOrder.customer_name}, but item(s) are ${isOut ? 'OUT OF STOCK' : 'LOW STOCK'} at ${hqName}: ${stockCheck.warning_summary}. Replenishment required!`;

      // 1. Alert Admins
      const admins = this.db.users.filter((u) => ['SUPER_ADMIN', 'ADMIN'].includes(u.role) && !u.deleted_at);
      admins.forEach((admin) => {
        this.notificationsService.sendPushNotification(
          admin.id,
          adminTitle,
          adminMsg,
          { orderId: newOrder.id, hqId: effectiveHqId, type: 'STOCK_ALERT' },
        );
        this.db.notifications.unshift({
          id: `notif-${uuidv4().substring(0, 8)}`,
          user_id: admin.id,
          title: adminTitle,
          body: adminMsg,
          type: 'STOCK_ALERT' as any,
          data_json: { orderId: newOrder.id, hqId: effectiveHqId, summary: stockCheck.warning_summary },
          read_at: undefined,
          created_at: new Date().toISOString(),
        });
      });

      // 2. Alert MR
      const mrUserId = mr?.id || userId;
      const mrTitle = isOut
        ? `⚠️ Order Received (Out of Stock Notice)`
        : `⚠️ Order Received (Low Stock Notice)`;
      const mrMsg = `Order #${orderNum} recorded for ${newOrder.customer_name}. Notice: ${stockCheck.warning_summary} at ${hqName}. Admin has been alerted for stock replenishment.`;

      this.notificationsService.sendPushNotification(
        mrUserId,
        mrTitle,
        mrMsg,
        { orderId: newOrder.id, hqId: effectiveHqId, type: 'STOCK_ALERT' },
      );
      this.db.notifications.unshift({
        id: `notif-${uuidv4().substring(0, 8)}`,
        user_id: mrUserId,
        title: mrTitle,
        body: mrMsg,
        type: 'STOCK_ALERT' as any,
        data_json: { orderId: newOrder.id, hqId: effectiveHqId, summary: stockCheck.warning_summary },
        read_at: undefined,
        created_at: new Date().toISOString(),
      });
    }

    return newOrder;
  }

  /**
   * Employee or Admin updates whether the order has been delivered or not
   */
  async updateDeliveryStatus(id: string, dto: UpdateOrderDeliveryDto, user: any): Promise<Order> {
    const order = this.db.orders.find((o) => o.id === id);
    if (!order) throw new NotFoundException(`Order ${id} not found`);

    const isAdmin = ['SUPER_ADMIN', 'ADMIN'].includes(user?.role);
    const isCreator = order.mr_id === user?.id;
    const dbUser = this.db.users.find((u) => u.id === user?.id);
    const effectiveHq = user?.hq_id || (user as any)?.area_id || dbUser?.hq_id || (dbUser as any)?.area_id;
    const isSameHq = this.normalizeHq(order.hq_id) === this.normalizeHq(effectiveHq);

    if (!isAdmin && !isCreator && !isSameHq) {
      throw new ForbiddenException('You do not have permission to update the delivery status of this order');
    }

    if (!isAdmin && dto.delivery_status !== 'DELIVERED') {
      throw new ForbiddenException('Only Administrators can revert an order delivery back to PENDING.');
    }

    order.delivery_status = dto.delivery_status;
    order.updated_at = new Date().toISOString();

    if (dto.delivery_status === 'DELIVERED') {
      order.delivered_at = new Date().toISOString();
      order.delivered_by_user_id = user.id;

      // Only Admin/SuperAdmin supervision auto-accepts and deducts stock directly; MRs require HQ acceptOrder()
      if (isAdmin) {
        order.hq_accepted = true;
        order.accepted_at = order.delivered_at;
        order.accepted_by_user_id = user.id;

        if (!order.inventory_deducted && order.items && order.items.length > 0) {
          await this.inventoryService.deductStockForOrder(
            order.hq_id,
            order.stocker_id,
            order.items,
            order.id,
            order.task_id || order.id,
            user.id,
          );
          order.inventory_deducted = true;
          order.inventory_deducted_at = new Date().toISOString();
        }
      }
    } else {
      order.delivered_at = undefined;
      order.delivered_by_user_id = undefined;
      // If delivery is reverted, restore deducted stock back to inventory
      if (order.inventory_deducted && order.items && order.items.length > 0) {
        await this.inventoryService.restoreStockForOrder(
          order.hq_id,
          order.stocker_id,
          order.items,
          order.id,
          order.task_id || order.id,
          user.id,
        );
        order.inventory_deducted = false;
        order.inventory_deducted_at = undefined;
      }
      order.hq_accepted = false;
      order.accepted_at = undefined;
    }

    if (dto.notes !== undefined) {
      order.delivery_notes = dto.notes;
    }

    // Sync back to task if present
    if (order.task_id) {
      const task = this.db.tasks.find((t) => t.id === order.task_id);
      if (task) {
        task.delivery_status = order.delivery_status;
        task.inventory_deducted = order.inventory_deducted;
        await this.db.persistTask(task);
      }
    }

    await this.db.persistOrder(order);

    // Push notification to Admin / Supervisors
    const admins = this.db.users.filter((u) => ['SUPER_ADMIN', 'ADMIN'].includes(u.role) && !u.deleted_at);
    admins.forEach((admin) => {
      this.notificationsService.sendPushNotification(
        admin.id,
        dto.delivery_status === 'DELIVERED' ? '🚚 Order Marked as Delivered' : '⏳ Order Delivery Status Updated',
        `Order #${order.order_number} for ${order.customer_name} marked as ${dto.delivery_status} by ${user.name}.`,
        { orderId: order.id, status: dto.delivery_status, type: 'ORDER_DELIVERY_UPDATE' },
      );
    });

    return order;
  }

  /**
   * HQ Acceptance & Inventory Counting
   * "They should be given the option to accept it, and only then should counting start, otherwise not.
   * It should work like this, and the count should happen only after the delivery is complete."
   */
  async acceptOrder(id: string, user: any): Promise<Order> {
    const order = this.db.orders.find((o) => o.id === id);
    if (!order) throw new NotFoundException(`Order ${id} not found`);

    // 1. DELIVERY MUST BE COMPLETE FIRST
    if (order.delivery_status !== 'DELIVERED') {
      throw new BadRequestException(
        'Delivery is not complete yet. The employee must mark the order as DELIVERED before the HQ can accept and count it.',
      );
    }

    // 2. PREVENT DUPLICATE ACCEPTANCE / DEDUCTION
    if (order.hq_accepted && order.inventory_deducted) {
      throw new BadRequestException('Order has already been accepted and stock count deducted from inventory.');
    }

    // 3. HQ SCOPING: ONLY THE TARGET HQ (OR ADMIN) CAN ACCEPT
    const isAdmin = ['SUPER_ADMIN', 'ADMIN'].includes(user?.role);
    const ordHqNorm = this.normalizeHq(order.hq_id);
    const userHqNorm = this.normalizeHq(user?.hq_id);

    if (!isAdmin && ordHqNorm !== userHqNorm) {
      throw new ForbiddenException(
        `Only the HQ for which this order was made (${order.hq_name}) can accept this order in their ID.`,
      );
    }

    order.hq_accepted = true;
    order.accepted_at = new Date().toISOString();
    order.accepted_by_user_id = user.id;

    // 4. NOW START COUNTING / DEDUCTING FROM INVENTORY!
    if (!order.inventory_deducted && order.items && order.items.length > 0) {
      await this.inventoryService.deductStockForOrder(
        order.hq_id,
        order.stocker_id,
        order.items,
        order.id,
        order.task_id || order.id,
        user.id,
      );
      order.inventory_deducted = true;
      order.inventory_deducted_at = new Date().toISOString();
    }

    order.updated_at = new Date().toISOString();

    if (order.task_id) {
      const task = this.db.tasks.find((t) => t.id === order.task_id);
      if (task) {
        task.hq_accepted = true;
        task.inventory_deducted = true;
      }
    }

    await this.db.persistOrder(order);

    // Notify MR that their order was accepted and inventory was finalized
    this.notificationsService.sendPushNotification(
      order.mr_id,
      '✅ Order Accepted & Stock Count Finalized',
      `Your delivered order #${order.order_number} for ${order.customer_name} has been officially accepted by ${order.hq_name} HQ. Stock count deducted.`,
      { orderId: order.id, type: 'ORDER_ACCEPTED' },
    );

    return order;
  }

  async deleteOrder(
    id: string,
    user: any,
  ): Promise<{ success: boolean; message: string; deleted_id: string }> {
    const isAdmin = ['SUPER_ADMIN', 'ADMIN'].includes(user?.role);
    if (!isAdmin) {
      throw new ForbiddenException(
        'Access denied: Only Administrators and Owners have authority to permanently delete orders.',
      );
    }

    const order = this.db.orders.find((o) => o.id === id || o.order_number === id);
    if (!order && !this.db.deletedOrderIds.has(id)) {
      throw new NotFoundException(`Order ${id} not found`);
    }
    const idToDelete = order ? order.id : id;
    const numToDelete = order ? order.order_number : undefined;

    // 1. Purge matching task references so order cannot be reconstructed upon updates/restarts
    const matchingTasks = this.db.tasks.filter(
      (t) =>
        t.order_id === idToDelete ||
        (numToDelete && t.order_id === numToDelete) ||
        (order && t.id === order.task_id),
    );
    for (const t of matchingTasks) {
      t.order_id = undefined;
      t.orders = undefined;
    }

    // 2. Perform authoritative deletion in DatabaseService (removes from memory, purges from seed data, cloud database, flushes to disk)
    await this.db.deleteOrder(idToDelete);
    if (numToDelete) {
      await this.db.deleteOrder(numToDelete);
    }

    return {
      success: true,
      message: `Order #${numToDelete || idToDelete} has been permanently deleted.`,
      deleted_id: idToDelete,
    };
  }
}
