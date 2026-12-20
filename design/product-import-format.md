# Product Import File Format

Bulk product creation is available from **Stock / Store Mgt → Products → Import**. The endpoint is `POST /api/v1/products/import` and accepts a multipart upload with a `file` field plus an optional `default_department_id`.

## Accepted files

| Format | Extensions | Notes |
|---|---|---|
| CSV | `.csv`, `.txt` | Comma or semicolon delimited. First row must be the header. |
| Excel | `.xlsx`, `.xlsm` | First worksheet only. Header in the first row. |

Maximum file size: 5 MB. Legacy `.xls` files are not supported — save as `.xlsx` or CSV.

## Columns

| Column | Required | Description |
|---|---|---|
| `name` | Yes | Product name, up to 200 characters. |
| `department` | Yes* | Department name or numeric ID. *Optional when a Default department is selected in the import dialog. |
| `sku` | No | Product code. |
| `barcode` | No | One barcode; stored on the product. |
| `category` | No | Created automatically if it does not exist. |
| `brand` | No | Created automatically if it does not exist. |
| `unit` | No | Created automatically if it does not exist (code derived from the first 3 letters). |
| `cost_price` | No | Numeric, defaults to `0`. |
| `selling_price` | No | Numeric, defaults to `0`. |
| `tax_rate` | No | Numeric percentage, defaults to `0`. |
| `low_stock_threshold` | No | Numeric reorder level. |
| `requires_expiry` | No | `yes` / `no`, `true` / `false`, `1` / `0`. Defaults to `no`. |
| `expiry_date` | No | Any parseable date; stored as `YYYY-MM-DD`. |
| `freshness_days` | No | Positive whole number. |
| `is_active` | No | `yes` / `no`. Defaults to `yes`. |

Only `name` and a department are mandatory. Extra columns are ignored. Blank rows are skipped.

### Header aliases

The importer is case-insensitive and accepts common spellings: `Product Name` / `Item Name` → `name`, `Department Name` / `Department ID` → `department`, `Price` / `Sell Price` → `selling_price`, `Cost` → `cost_price`, `Reorder Level` → `low_stock_threshold`, `Active` → `is_active`.

## CSV template

```csv
name,sku,barcode,category,brand,unit,department,cost_price,selling_price,tax_rate,low_stock_threshold,requires_expiry,expiry_date,freshness_days,is_active
Example Notebook,NB-100,1234567890123,Stationery,Acme,pcs,Main Store,150,300,0,5,no,,0,yes
Example Pen,,2222222222222,Stationery,Acme,pcs,Main Store,30,80,0,10,no,,0,yes
```

A downloadable template is also available from the import dialog (**Template** button).

## Behaviour and results

- Each row is processed independently: valid rows are created, invalid rows are reported and skipped.
- The response contains `imported`, `failed`, and `errors` (up to 20 messages, e.g. `Row 4: Product name is required.`).
- A successful import refreshes the product list automatically.
- Imports are audit-logged as `product.imported`.
- Permission required: `products.create` (Business Admin / Super Admin).
