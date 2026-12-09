"""Fixed-seed Faker data generator for QueryCart (1,000 customers, 200 products, 10,000 seasonal orders)."""

from datetime import datetime, timedelta
from pathlib import Path
import random
from typing import Dict, List, Tuple

from faker import Faker
from sqlalchemy import Engine, create_engine, func, select
from sqlalchemy.orm import Session

from src.db.models import (
    Base,
    Category,
    Coupon,
    Customer,
    Inventory,
    Order,
    OrderItem,
    Payment,
    Product,
    Return,
    Review,
    Shipment,
    Supplier,
)

DEFAULT_SEED = 42
ANCHOR_END_DATE = datetime(2026, 11, 26, 23, 59, 0)
TWO_YEAR_DAYS = 730

CATEGORIES_DATA: Tuple[Tuple[str, str, Tuple[float, float]], ...] = (
    ("Electronics", "Headphones, smart devices, chargers, and accessories", (35.0, 420.0)),
    ("Home & Kitchen", "Cookware, small appliances, storage, and home goods", (18.0, 260.0)),
    ("Apparel", "Everyday clothing, outerwear, footwear, and basics", (20.0, 180.0)),
    ("Beauty & Personal Care", "Skincare, grooming, haircare, and wellness", (12.0, 110.0)),
    ("Sports & Outdoors", "Fitness gear, camping equipment, and hydration", (22.0, 290.0)),
    ("Office Supplies", "Desks, organizers, notebooks, and peripherals", (10.0, 195.0)),
    ("Books & Media", "Business, fiction, technical guides, and audio", (12.0, 55.0)),
    ("Toys & Games", "Board games, puzzles, STEM kits, and collectibles", (15.0, 120.0)),
)

PRODUCT_ADJECTIVES = (
    "Pro", "Essential", "Compact", "Studio", "Ultra", "Classic",
    "Aero", "Eco", "Smart", "Precision", "Travel", "Premier",
)

PRODUCT_NOUNS: Dict[str, Tuple[str, ...]] = {
    "Electronics": ("Earbuds", "Power Bank", "USB-C Hub", "Webcam", "Smart Plug", "Speaker"),
    "Home & Kitchen": ("Coffee Grinder", "Air Fryer", "Chef Knife", "Kettle", "Blender", "Storage Set"),
    "Apparel": ("Hoodie", "Running Tee", "Chino Pants", "Rain Jacket", "Sneakers", "Wool Socks"),
    "Beauty & Personal Care": ("Vitamin C Serum", "Hydrating Cream", "Hair Dryer", "Cleanser", "Sunscreen", "Trimmer"),
    "Sports & Outdoors": ("Yoga Mat", "Insulated Flask", "Trail Backpack", "Kettlebell", "Camping Lantern", "Resistance Bands"),
    "Office Supplies": ("Laptop Stand", "Mechanical Keyboard", "Gel Pen Pack", "Desk Organizer", "Monitor Arm", "Notebook Set"),
    "Books & Media": ("Analytics Handbook", "Design Systems Guide", "Modern Fiction", "SQL Pocket Reference", "Startup Playbook", "World Atlas"),
    "Toys & Games": ("Strategy Board Game", "STEM Robotics Kit", "1000-Piece Puzzle", "Card Deck", "Building Blocks", "Chess Set"),
}

# Monthly seasonal demand weights (Jan..Dec): strong Q4 holiday peak + July mid-year surge.
MONTH_SEASONALITY: Dict[int, float] = {
    1: 0.74,
    2: 0.72,
    3: 0.88,
    4: 0.94,
    5: 1.00,
    6: 1.04,
    7: 1.24,
    8: 1.02,
    9: 0.98,
    10: 1.12,
    11: 1.58,
    12: 1.82,
}

WAREHOUSES = ("East-NJ", "Central-TX", "West-CA", "Midwest-IL")
CARRIERS = ("UPS", "FedEx", "USPS", "DHL")
PAYMENT_METHODS = ("credit_card", "debit_card", "paypal", "apple_pay", "bank_transfer")
RETURN_REASONS = ("defective", "wrong_size", "not_as_described", "arrived_late", "changed_mind")


def _build_seasonal_day_pool(
    end_date: datetime,
    num_days: int,
    rng: random.Random,
) -> Tuple[List[datetime], List[float]]:
    start_date = end_date - timedelta(days=num_days - 1)
    days: List[datetime] = []
    weights: List[float] = []
    midpoint = start_date + timedelta(days=num_days // 2)

    for offset in range(num_days):
        day = start_date + timedelta(days=offset)
        seasonal_w = MONTH_SEASONALITY[day.month]
        # Subtle 12% year-over-year growth in the second year
        yoy_w = 1.12 if day >= midpoint else 1.0
        # Weekend boost
        weekend_w = 1.15 if day.weekday() >= 4 else 1.0
        jitter = rng.uniform(0.92, 1.08)
        days.append(day)
        weights.append(seasonal_w * yoy_w * weekend_w * jitter)

    return days, weights


def seed_database(
    db_path: Path,
    seed: int = DEFAULT_SEED,
    num_customers: int = 1000,
    num_products: int = 200,
    num_orders: int = 10000,
    end_date: datetime = ANCHOR_END_DATE,
    force_reseed: bool = False,
) -> Engine:
    """Create all 12 tables and populate deterministic e-commerce data."""
    db_path.parent.mkdir(parents=True, exist_ok=True)
    if force_reseed and db_path.exists():
        db_path.unlink()

    engine = create_engine(f"sqlite:///{db_path}", future=True)
    Base.metadata.create_all(engine)

    with Session(engine) as session:
        existing_orders = session.scalar(select(func.count(Order.id))) or 0
        if existing_orders > 0 and not force_reseed:
            return engine

        faker = Faker("en_US")
        Faker.seed(seed)
        rng = random.Random(seed)

        # 1. Categories (8)
        categories: List[Category] = []
        cat_price_ranges: Dict[int, Tuple[float, float]] = {}
        for idx, (cat_name, cat_desc, price_range) in enumerate(CATEGORIES_DATA, start=1):
            cat = Category(id=idx, name=cat_name, description=cat_desc)
            categories.append(cat)
            cat_price_ranges[idx] = price_range
        session.add_all(categories)

        # 2. Suppliers (20)
        suppliers: List[Supplier] = []
        for idx in range(1, 21):
            company = faker.company()
            suppliers.append(
                Supplier(
                    id=idx,
                    name=company,
                    contact_email=f"orders@{faker.domain_name()}",
                    country=rng.choices(
                        ["United States", "Canada", "Germany", "Japan", "Vietnam"],
                        weights=[0.45, 0.15, 0.15, 0.15, 0.10],
                    )[0],
                    lead_time_days=rng.randint(3, 21),
                )
            )
        session.add_all(suppliers)

        # 3. Customers (1,000) with realistic segment distribution & repeat buyer weights
        customers: List[Customer] = []
        customer_weights: List[float] = []
        start_window = end_date - timedelta(days=TWO_YEAR_DAYS + 180)
        for idx in range(1, num_customers + 1):
            segment = rng.choices(
                ["Consumer", "VIP", "Small Business"],
                weights=[0.66, 0.20, 0.14],
            )[0]
            created_at = start_window + timedelta(
                days=rng.randint(0, TWO_YEAR_DAYS + 90),
                hours=rng.randint(0, 23),
                minutes=rng.randint(0, 59),
            )
            customers.append(
                Customer(
                    id=idx,
                    name=faker.name(),
                    email=f"customer{idx}.{faker.user_name()}@{faker.free_email_domain()}",
                    segment=segment,
                    city=faker.city(),
                    state=faker.state_abbr(),
                    country="United States",
                    created_at=created_at,
                )
            )
            # Pareto / repeat-buyer weight: VIPs & top ~25% buy significantly more often
            if segment == "VIP":
                customer_weights.append(rng.uniform(4.5, 9.0))
            elif segment == "Small Business":
                customer_weights.append(rng.uniform(2.0, 4.5))
            else:
                customer_weights.append(rng.paretovariate(1.6))
        session.add_all(customers)

        # 4. Products (200) & Inventory (200)
        products: List[Product] = []
        inventories: List[Inventory] = []
        product_price_map: Dict[int, float] = {}
        product_weights: List[float] = []
        for idx in range(1, num_products + 1):
            cat = categories[(idx - 1) % len(categories)]
            nouns = PRODUCT_NOUNS[cat.name]
            noun = nouns[(idx // len(categories)) % len(nouns)]
            adj = PRODUCT_ADJECTIVES[(idx * 3) % len(PRODUCT_ADJECTIVES)]
            prod_name = f"{adj} {noun} #{idx:03d}"

            low, high = cat_price_ranges[cat.id]
            unit_price = round(rng.uniform(low, high), 2)
            margin = rng.uniform(0.35, 0.58)
            unit_cost = round(unit_price * (1.0 - margin), 2)
            created_at = end_date - timedelta(days=rng.randint(400, 900))

            products.append(
                Product(
                    id=idx,
                    sku=f"QC-{cat.id:02d}-{idx:04d}",
                    name=prod_name,
                    category_id=cat.id,
                    supplier_id=rng.randint(1, 20),
                    unit_cost=unit_cost,
                    unit_price=unit_price,
                    is_active=rng.random() > 0.05,
                    created_at=created_at,
                )
            )
            stock_qty = rng.randint(0, 320)
            reorder_level = rng.randint(15, 50)
            inventories.append(
                Inventory(
                    id=idx,
                    product_id=idx,
                    stock_qty=stock_qty,
                    reorder_level=reorder_level,
                    warehouse_location=rng.choice(WAREHOUSES),
                    updated_at=end_date - timedelta(days=rng.randint(0, 14)),
                )
            )
            product_price_map[idx] = unit_price
            # Some hero products sell much more frequently
            product_weights.append(rng.paretovariate(1.5))

        session.add_all(products)
        session.add_all(inventories)

        # 5. Coupons (12)
        coupons: List[Coupon] = []
        coupon_specs = [
            ("WELCOME10", "percent", 10.0, 40.0),
            ("SAVE20", "fixed", 20.0, 120.0),
            ("HOLIDAY15", "percent", 15.0, 75.0),
            ("VIP25", "percent", 25.0, 150.0),
            ("SUMMER12", "percent", 12.0, 50.0),
            ("FREESHIP10", "fixed", 10.0, 50.0),
            ("FLASH18", "percent", 18.0, 90.0),
            ("BUNDLE30", "fixed", 30.0, 200.0),
            ("SPRING10", "percent", 10.0, 35.0),
            ("LOYAL15", "percent", 15.0, 60.0),
            ("CYBER20", "percent", 20.0, 100.0),
            ("BIZ15", "percent", 15.0, 180.0),
        ]
        for idx, (code, dtype, dval, min_amt) in enumerate(coupon_specs, start=1):
            coupons.append(
                Coupon(
                    id=idx,
                    code=code,
                    discount_type=dtype,
                    discount_value=dval,
                    min_order_amount=min_amt,
                    valid_from=end_date - timedelta(days=TWO_YEAR_DAYS),
                    valid_to=end_date + timedelta(days=90),
                    is_active=True,
                )
            )
        session.add_all(coupons)

        # 6. Orders (10,000 over 2 years), OrderItems, Payments, Shipments, Returns, Reviews
        days_pool, day_weights = _build_seasonal_day_pool(end_date, TWO_YEAR_DAYS, rng)
        chosen_days = rng.choices(days_pool, weights=day_weights, k=num_orders)
        chosen_customers = rng.choices(range(1, num_customers + 1), weights=customer_weights, k=num_orders)

        orders: List[Order] = []
        order_items: List[OrderItem] = []
        payments: List[Payment] = []
        shipments: List[Shipment] = []
        returns: List[Return] = []
        reviews: List[Review] = []

        item_id_counter = 1
        payment_id_counter = 1
        shipment_id_counter = 1
        return_id_counter = 1
        review_id_counter = 1

        # Pre-generate orders sorted chronologically by day for clean IDs
        order_pairs = sorted(zip(chosen_days, chosen_customers), key=lambda pair: pair[0])

        for order_id, (order_day, customer_id) in enumerate(order_pairs, start=1):
            order_dt = order_day.replace(
                hour=rng.randint(6, 23),
                minute=rng.randint(0, 59),
                second=rng.randint(0, 59),
            )
            status = rng.choices(
                ["completed", "shipped", "processing", "cancelled", "returned"],
                weights=[0.74, 0.10, 0.04, 0.05, 0.07],
            )[0]

            # 1-4 distinct products per order
            n_items = rng.choices([1, 2, 3, 4], weights=[0.50, 0.30, 0.14, 0.06])[0]
            picked_products = rng.choices(range(1, num_products + 1), weights=product_weights, k=n_items)

            subtotal = 0.0
            first_item_id = item_id_counter
            first_item_total = 0.0

            for pos, prod_id in enumerate(picked_products):
                qty = rng.choices([1, 2, 3], weights=[0.76, 0.18, 0.06])[0]
                u_price = product_price_map[prod_id]
                l_total = round(u_price * qty, 2)
                subtotal += l_total
                if pos == 0:
                    first_item_total = l_total

                order_items.append(
                    OrderItem(
                        id=item_id_counter,
                        order_id=order_id,
                        product_id=prod_id,
                        quantity=qty,
                        unit_price=u_price,
                        line_total=l_total,
                    )
                )
                item_id_counter += 1

            subtotal = round(subtotal, 2)
            coupon_id = None
            discount = 0.0
            if rng.random() < 0.24:
                coupon = rng.choice(coupons)
                if subtotal >= coupon.min_order_amount:
                    coupon_id = coupon.id
                    if coupon.discount_type == "percent":
                        discount = round(subtotal * (coupon.discount_value / 100.0), 2)
                    else:
                        discount = min(subtotal, coupon.discount_value)

            shipping_cost = 0.0 if (subtotal - discount) >= 75.0 else 7.95
            total_amount = round(max(0.0, subtotal - discount + shipping_cost), 2)

            orders.append(
                Order(
                    id=order_id,
                    customer_id=customer_id,
                    coupon_id=coupon_id,
                    order_date=order_dt,
                    status=status,
                    subtotal_amount=subtotal,
                    discount_amount=discount,
                    shipping_cost=shipping_cost,
                    total_amount=total_amount,
                )
            )

            # Payment record
            if status == "cancelled":
                pay_status = "failed" if rng.random() < 0.4 else "refunded"
            elif status == "returned":
                pay_status = "refunded"
            elif status == "processing":
                pay_status = "pending" if rng.random() < 0.3 else "paid"
            else:
                pay_status = "paid"

            payments.append(
                Payment(
                    id=payment_id_counter,
                    order_id=order_id,
                    payment_method=rng.choices(
                        PAYMENT_METHODS,
                        weights=[0.46, 0.22, 0.16, 0.11, 0.05],
                    )[0],
                    payment_status=pay_status,
                    amount=total_amount,
                    paid_at=order_dt + timedelta(minutes=rng.randint(1, 15)),
                )
            )
            payment_id_counter += 1

            # Shipment record (skipped only for cancelled orders)
            if status != "cancelled":
                shipped_at = order_dt + timedelta(hours=rng.randint(6, 48))
                if status in ("completed", "returned"):
                    deliv_status = "delivered"
                    delivered_at = shipped_at + timedelta(days=rng.randint(2, 6))
                elif status == "shipped":
                    deliv_status = "in_transit" if rng.random() < 0.85 else "delayed"
                    delivered_at = None
                else:
                    shipped_at = None
                    delivered_at = None
                    deliv_status = "in_transit"

                shipments.append(
                    Shipment(
                        id=shipment_id_counter,
                        order_id=order_id,
                        carrier=rng.choice(CARRIERS),
                        tracking_number=f"TRK-{order_id:06d}-{rng.randint(1000, 9999)}",
                        shipped_at=shipped_at,
                        delivered_at=delivered_at,
                        delivery_status=deliv_status,
                    )
                )
                shipment_id_counter += 1

            # Return record for returned orders
            if status == "returned":
                refund_amt = round(min(total_amount, first_item_total), 2)
                returns.append(
                    Return(
                        id=return_id_counter,
                        order_id=order_id,
                        order_item_id=first_item_id,
                        reason=rng.choice(RETURN_REASONS),
                        refund_amount=refund_amt,
                        return_date=order_dt + timedelta(days=rng.randint(5, 22)),
                        status=rng.choices(["processed", "approved", "rejected"], weights=[0.75, 0.20, 0.05])[0],
                    )
                )
                return_id_counter += 1

            # Product review (~18% of completed orders leave a review)
            if status == "completed" and rng.random() < 0.18:
                rating = rng.choices([5, 4, 3, 2, 1], weights=[0.48, 0.28, 0.13, 0.06, 0.05])[0]
                reviews.append(
                    Review(
                        id=review_id_counter,
                        product_id=picked_products[0],
                        customer_id=customer_id,
                        rating=rating,
                        title=faker.sentence(nb_words=5).rstrip("."),
                        comment=faker.sentence(nb_words=14),
                        created_at=order_dt + timedelta(days=rng.randint(4, 20)),
                    )
                )
                review_id_counter += 1

        session.add_all(orders)
        session.add_all(order_items)
        session.add_all(payments)
        session.add_all(shipments)
        session.add_all(returns)
        session.add_all(reviews)
        session.commit()

    return engine
