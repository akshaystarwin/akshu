import React, { useMemo, useState } from 'react';
import { useApp } from '../context/AppContext';
import { AppShell } from './AppShell';
import { ProductImage } from './ProductImage';
import {
  BUSINESS_RULES,
  getStockClassification,
  isRestockNeeded,
} from '../config/businessRules';
import { CatalogueStockFilter, Product, ZoneRegion } from '../types';
import { runSmartProductSearch } from '../lib/geminiClient';
import { BarcodeScannerModal } from './BarcodeScannerModal';
import { ProductFormModal } from './ProductFormModal';

export function CatalogueScreen() {
  const {
    role,
    authMode,
    products,
    categories,
    draftCart,
    addToDraftCart,
    catalogueStockFilter,
    setCatalogueStockFilter,
    navigate,
    spreadsheetId,
    isOnline,
    isLoadingDb,
    refreshDatabase,
  } = useApp();

  const [viewMode, setViewMode] = useState<'list' | 'grid'>('list');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<string>('all');
  const [region, setRegion] = useState<'all' | ZoneRegion>('all');
  const [justAddedId, setJustAddedId] = useState<string | null>(null);

  // Smart Search state (always optional; falls back cleanly to standard keyword filter)
  const [isSmartSearching, setIsSmartSearching] = useState(false);
  const [smartMatchedIds, setSmartMatchedIds] = useState<string[] | null>(null);
  const [smartExplanation, setSmartExplanation] = useState<string | null>(null);
  const [smartError, setSmartError] = useState<string | null>(null);

  // Barcode Scanner & Admin Add Product Modals
  const [scannerOpen, setScannerOpen] = useState(false);
  const [addProductOpen, setAddProductOpen] = useState(false);

  const categoryTabs = useMemo(() => {
    const seen = new Set<string>();
    const names: string[] = [];
    categories.forEach((c) => {
      const cat = c.category.trim();
      if (cat && !seen.has(cat)) {
        seen.add(cat);
        names.push(cat);
      }
    });
    products.forEach((p) => {
      const cat = p.category.trim();
      if (cat && !seen.has(cat)) {
        seen.add(cat);
        names.push(cat);
      }
    });
    return [{ id: 'all', label: 'All Items' }, ...names.map((n) => ({ id: n, label: n }))];
  }, [categories, products]);

  const filteredProducts = useMemo(() => {
    const q = search.toLowerCase().trim();
    if (smartMatchedIds !== null) {
      const idSet = new Set(smartMatchedIds);
      return products.filter((p) => p.is_active && idSet.has(p.product_id));
    }

    return products.filter((p) => {
      if (!p.is_active) return false;
      const okCat =
        category === 'all' ||
        p.category.trim().toLowerCase() === category.trim().toLowerCase();
      const okReg = region === 'all' || p.region === region;
      const cls = getStockClassification(p.stock_qty);
      const okStk =
        catalogueStockFilter === 'all'
          ? true
          : catalogueStockFilter === 'needs-restock'
          ? isRestockNeeded(p.stock_qty)
          : cls.status === catalogueStockFilter;
      const okQ =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.product_id.toLowerCase().includes(q) ||
        p.sku_barcode.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.attributes.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q);
      return okCat && okReg && okStk && okQ;
    });
  }, [products, search, category, region, catalogueStockFilter, smartMatchedIds]);

  const draftSummary = useMemo(() => {
    let itemsCount = 0;
    let totalValue = 0;
    draftCart.forEach((ci) => {
      const prod = products.find((p) => p.product_id === ci.product_id);
      if (prod) {
        itemsCount += 1;
        totalValue += ci.qty * prod.b2b_price;
      }
    });
    return { itemsCount, totalValue };
  }, [draftCart, products]);

  const handleAdd = (e: React.MouseEvent, productId: string) => {
    e.stopPropagation();
    addToDraftCart(productId);
    setJustAddedId(productId);
    setTimeout(() => setJustAddedId((curr) => (curr === productId ? null : curr)), 1200);
  };

  const clearSmartSearch = () => {
    setSmartMatchedIds(null);
    setSmartExplanation(null);
    setSmartError(null);
  };

  const handleSmartSearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const q = search.trim();
    if (!q) {
      clearSmartSearch();
      return;
    }

    if (authMode === 'name') {
      setSmartMatchedIds(null);
      setSmartExplanation(null);
      setSmartError('Showing instant keyword matches. Connect Google to use AI Smart Search.');
      return;
    }

    setIsSmartSearching(true);
    setSmartError(null);
    try {
      const catNames = categoryTabs.filter((c) => c.id !== 'all').map((c) => c.label);
      const res = await runSmartProductSearch({
        query: q,
        products,
        categories: catNames,
      });
      setRegion(res.region);
      setCategory(res.category);
      setCatalogueStockFilter(res.stockHint);
      setSmartMatchedIds(res.matchedProductIds);
      setSmartExplanation(res.explanation);
    } catch (err) {
      // Fall back cleanly to standard keyword filtering if AI fails
      setSmartMatchedIds(null);
      setSmartExplanation(null);
      setSmartError(
        err instanceof Error
          ? `${err.message} Showing standard keyword matches instead.`
          : 'Smart search unavailable. Showing standard keyword matches instead.'
      );
    } finally {
      setIsSmartSearching(false);
    }
  };

  const handleOpenScannedProduct = (prod: Product) => {
    navigate('product-detail', { productId: prod.product_id });
  };

  const stockFilterOptions: { id: CatalogueStockFilter; label: string }[] = [
    { id: 'all', label: 'All' },
    { id: 'needs-restock', label: `Needs Restock (<${BUSINESS_RULES.stock.criticalBelow})` },
    { id: 'out-of-stock', label: 'OUT OF STOCK' },
    { id: 'critical', label: 'CRITICAL STATUS' },
    { id: 'low', label: 'LOW' },
    { id: 'ok', label: 'OK' },
  ];

  return (
    <AppShell mode="tab">
      <div className="flex flex-col gap-4">
        {/* Title, SKU Count, Refresh & Grid/List Switcher */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex flex-col">
            <h1 className="font-headline text-[24px] leading-[30px] font-bold text-on-surface">
              {viewMode === 'grid' ? 'Marketplace' : 'Product Catalogue'}
            </h1>
            <span className="font-label text-[13px] text-on-surface-variant tabular-nums">
              {isLoadingDb
                ? 'Loading live products...'
                : `${filteredProducts.length} bulk ${filteredProducts.length === 1 ? 'SKU' : 'SKUs'}`}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {role === 'admin' && (
              <button
                type="button"
                onClick={() => setAddProductOpen(true)}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-[10px] bg-primary text-on-primary font-label text-[12px] font-semibold hover:opacity-90"
              >
                <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
                  add
                </span>
                <span className="hidden sm:inline">Add Product</span>
              </button>
            )}

            {spreadsheetId && (
              <button
                type="button"
                disabled={!isOnline || isLoadingDb}
                onClick={() => void refreshDatabase()}
                aria-label="Refresh catalogue"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[38px] rounded-[10px] bg-surface-container-low border border-outline-variant text-on-surface font-label text-[12px] font-semibold hover:bg-surface-container disabled:opacity-50"
              >
                <span
                  className={`material-symbols-outlined text-[17px] text-primary ${
                    isLoadingDb ? 'animate-spin' : ''
                  }`}
                  aria-hidden="true"
                >
                  refresh
                </span>
                <span className="hidden sm:inline">Refresh</span>
              </button>
            )}

            <div
              className="inline-flex items-center bg-surface-container rounded-[12px] p-1 gap-1"
              role="group"
              aria-label="View layout"
            >
              <button
                type="button"
                onClick={() => setViewMode('list')}
                aria-label="List view"
                aria-pressed={viewMode === 'list'}
                className={`inline-flex items-center justify-center w-9 h-8 rounded-[8px] transition-colors ${
                  viewMode === 'list'
                    ? 'bg-surface text-primary shadow-sm'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  view_list
                </span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                aria-label="Grid view"
                aria-pressed={viewMode === 'grid'}
                className={`inline-flex items-center justify-center w-9 h-8 rounded-[8px] transition-colors ${
                  viewMode === 'grid'
                    ? 'bg-surface text-primary shadow-sm'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  grid_view
                </span>
              </button>
            </div>
          </div>
        </div>

        {/* Search Bar with Smart Search & Barcode Scanner */}
        <form onSubmit={handleSmartSearch} className="flex items-center gap-2">
          <div className="relative flex-1 flex items-center">
            <span
              aria-hidden="true"
              className="material-symbols-outlined absolute left-3.5 text-on-surface-variant text-[20px]"
            >
              search
            </span>
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                if (smartMatchedIds !== null || smartError) clearSmartSearch();
              }}
              placeholder='Try "low stock rice in South" or SKU...'
              aria-label="Search Catalogue"
              className="w-full rounded-[12px] border border-outline-variant bg-surface-container-low pl-11 pr-11 py-3 font-body text-[15px] text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
            />
            <button
              type="button"
              onClick={() => setScannerOpen(true)}
              aria-label="Scan barcode or enter SKU"
              title="Scan barcode with camera or type SKU"
              className="absolute right-1.5 inline-flex items-center justify-center w-9 h-9 rounded-[8px] text-primary hover:bg-primary-container transition-colors"
            >
              <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
                qr_code_scanner
              </span>
            </button>
          </div>

          <button
            type="submit"
            disabled={!isOnline || isSmartSearching || !search.trim() || products.length === 0}
            className="shrink-0 inline-flex items-center gap-1.5 px-3.5 py-3 min-h-[44px] rounded-[12px] bg-primary-container text-primary border border-primary/25 font-label text-[13px] font-semibold hover:bg-primary hover:text-on-primary transition-colors disabled:opacity-50"
          >
            <span
              className={`material-symbols-outlined text-[18px] ${
                isSmartSearching ? 'animate-spin' : ''
              }`}
              aria-hidden="true"
            >
              {isSmartSearching ? 'progress_activity' : 'auto_awesome'}
            </span>
            <span className="hidden sm:inline">
              {isSmartSearching ? 'Searching...' : 'Smart Search'}
            </span>
          </button>
        </form>

        {smartExplanation && (
          <div className="bg-primary-container border border-primary/25 text-on-primary-container rounded-[12px] px-3.5 py-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="material-symbols-outlined text-[18px] text-primary shrink-0" aria-hidden="true">
                auto_awesome
              </span>
              <span className="font-label text-[13px] font-medium">{smartExplanation}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                clearSmartSearch();
                setCategory('all');
                setRegion('all');
                setCatalogueStockFilter('all');
                setSearch('');
              }}
              className="font-label text-[12px] font-semibold text-primary underline shrink-0"
            >
              Clear
            </button>
          </div>
        )}

        {smartError && (
          <div className="bg-accent-container border border-accent/40 text-on-accent-container rounded-[12px] px-3.5 py-2 flex items-center justify-between gap-2">
            <span className="font-label text-[12px] font-medium">{smartError}</span>
            <button
              type="button"
              onClick={() => setSmartError(null)}
              className="font-label text-[12px] font-semibold underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Category Filter Tabs */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Product Categories">
          {categoryTabs.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => {
                clearSmartSearch();
                setCategory(cat.id);
              }}
              className={`shrink-0 px-4 py-2 rounded-full font-label text-[13px] font-semibold transition-colors whitespace-nowrap ${
                category === cat.id
                  ? 'bg-primary text-on-primary'
                  : 'bg-surface-container text-on-surface-variant hover:bg-primary-container'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>

        {/* Region Toggle & Stock Filter */}
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5 bg-surface-container-low border border-outline-variant rounded-[16px] p-3">
          <div className="flex items-center gap-2">
            <span className="font-label text-[12px] font-medium text-on-surface-variant shrink-0">
              Region
            </span>
            <div
              className="grid grid-cols-4 gap-1 bg-surface border border-outline-variant rounded-[12px] p-0.5 flex-1 md:max-w-xs"
              role="group"
              aria-label="Region filter"
            >
              {(['all', 'North', 'South', 'West'] as const).map((reg) => (
                <button
                  key={reg}
                  type="button"
                  onClick={() => {
                    clearSmartSearch();
                    setRegion(reg);
                  }}
                  className={`py-1.5 rounded-[8px] font-label text-[12px] font-medium transition-colors ${
                    region === reg
                      ? 'bg-primary text-on-primary'
                      : 'text-on-surface-variant hover:bg-surface-container-low'
                  }`}
                >
                  {reg === 'all' ? 'All' : reg}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2 min-w-0">
            <span className="font-label text-[12px] font-medium text-on-surface-variant shrink-0">
              Stock
            </span>
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5" role="group" aria-label="Stock filter">
              {stockFilterOptions.map((stk) => (
                <button
                  key={stk.id}
                  type="button"
                  onClick={() => {
                    clearSmartSearch();
                    setCatalogueStockFilter(stk.id);
                  }}
                  className={`shrink-0 px-2.5 py-1 rounded-full font-label text-[11px] font-semibold transition-colors whitespace-nowrap ${
                    catalogueStockFilter === stk.id
                      ? 'bg-on-surface text-surface'
                      : 'bg-surface border border-outline-variant text-on-surface-variant hover:bg-surface-container'
                  }`}
                >
                  {stk.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Active Restock Banner Indicator */}
        {catalogueStockFilter === 'needs-restock' && (
          <div className="bg-error-container border border-error/40 text-on-error-container rounded-[12px] px-4 py-2.5 flex items-center justify-between gap-2">
            <span className="font-label text-[13px] font-semibold">
              Showing items that need restocking (Critical Status or Out of Stock)
            </span>
            <button
              type="button"
              onClick={() => setCatalogueStockFilter('all')}
              className="font-label text-[12px] font-semibold text-error underline shrink-0"
            >
              Show All SKUs
            </button>
          </div>
        )}

        {/* Loading / Empty State */}
        {isLoadingDb && products.length === 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {[1, 2, 3, 4].map((n) => (
              <div
                key={n}
                className="h-36 rounded-[16px] bg-surface-container-low border border-outline-variant animate-pulse"
              />
            ))}
          </div>
        ) : products.length === 0 ? (
          <div className="bg-surface-container-low border border-outline-variant rounded-[16px] p-8 text-center flex flex-col items-center gap-2">
            <span className="material-symbols-outlined text-[32px] text-primary" aria-hidden="true">
              database
            </span>
            <p className="font-title text-[16px] font-semibold text-on-surface">
              Catalogue Not Loaded Yet
            </p>
            <p className="font-body text-[14px] text-on-surface-variant">
              {role === 'admin'
                ? 'Connect your Google Sheet or click Set Up Database to load live Products & Categories.'
                : 'Ask your Admin to load or initialize the Google Sheet database.'}
            </p>
            {role === 'admin' && (
              <button
                type="button"
                onClick={() => navigate('database-setup')}
                className="mt-2 px-4 py-2.5 rounded-[10px] bg-primary text-on-primary font-label text-[13px] font-semibold"
              >
                Connect / Set Up Sheet
              </button>
            )}
          </div>
        ) : filteredProducts.length === 0 ? (
          <div className="bg-surface-container-low border border-outline-variant rounded-[16px] p-8 text-center flex flex-col items-center gap-2">
            <span className="material-symbols-outlined text-[32px] text-on-surface-variant" aria-hidden="true">
              inventory_2
            </span>
            <p className="font-title text-[16px] font-semibold text-on-surface">No matching SKUs</p>
            <p className="font-body text-[14px] text-on-surface-variant">
              Try clearing the search query or category/region/stock filters.
            </p>
            <button
              type="button"
              onClick={() => {
                clearSmartSearch();
                setCategory('all');
                setRegion('all');
                setCatalogueStockFilter('all');
                setSearch('');
              }}
              className="mt-2 px-4 py-2 rounded-[10px] bg-primary text-on-primary font-label text-[13px] font-semibold"
            >
              Reset Filters
            </button>
          </div>
        ) : viewMode === 'list' ? (
          <section className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {filteredProducts.map((product) => {
              const cls = getStockClassification(product.stock_qty);
              const inCart = draftCart.find((c) => c.product_id === product.product_id);
              const isOutOfStock = product.stock_qty <= BUSINESS_RULES.stock.outOfStockMax;

              return (
                <article
                  key={product.product_id}
                  onClick={() => navigate('product-detail', { productId: product.product_id })}
                  className="bg-surface border border-outline-variant rounded-[16px] p-4 flex flex-col justify-between gap-3 cursor-pointer hover:bg-surface-container-low transition-colors"
                >
                  <div className="flex items-start gap-3">
                    <ProductImage product={product} className="w-20 h-20 rounded-[12px] shrink-0" />
                    <div className="flex-1 flex flex-col gap-1 min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <h2 className="font-title text-[16px] leading-[22px] font-semibold text-on-surface">
                          {product.name}
                        </h2>
                        <span
                          className={`shrink-0 inline-flex items-center px-2.5 py-0.5 rounded-full font-label text-[11px] font-bold tracking-wide ${cls.badgeClass}`}
                        >
                          {cls.label}
                        </span>
                      </div>
                      <p className="font-body text-[13px] text-on-surface-variant line-clamp-1">
                        {product.attributes || product.category} · MOQ: {product.min_order_qty}
                      </p>
                      <p className="font-mono text-[12px] text-on-surface-variant">
                        {product.product_id} · {product.sku_barcode} · {product.region}
                      </p>
                    </div>
                  </div>

                  <footer className="pt-2.5 border-t border-outline-variant flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex flex-col">
                      <span className="font-headline text-[20px] leading-[26px] font-semibold text-primary tabular-nums">
                        ₹{product.b2b_price.toLocaleString('en-IN')}
                      </span>
                      <span className={`font-label text-[12px] tabular-nums ${cls.textClass}`}>
                        {isOutOfStock
                          ? '0 units available'
                          : `${product.stock_qty} units in stock`}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap">
                      {role === 'admin' && cls.needsRestock && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            navigate('restock', { restockProductId: product.product_id });
                          }}
                          className="inline-flex items-center gap-1 px-3 py-2.5 rounded-[12px] bg-error-container text-error font-label text-[12px] font-semibold hover:opacity-90 whitespace-nowrap"
                        >
                          <span>Restock</span>
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={isOutOfStock}
                        onClick={(e) => handleAdd(e, product.product_id)}
                        className={`inline-flex items-center gap-1.5 px-4 py-2.5 rounded-[12px] font-label text-[13px] font-semibold transition-colors whitespace-nowrap ${
                          isOutOfStock
                            ? 'bg-surface-container text-on-surface-variant cursor-not-allowed'
                            : justAddedId === product.product_id
                            ? 'bg-success text-on-success'
                            : 'bg-primary text-on-primary hover:opacity-90'
                        }`}
                      >
                        <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                          {justAddedId === product.product_id ? 'check' : 'add'}
                        </span>
                        <span>
                          {isOutOfStock
                            ? 'OUT OF STOCK'
                            : justAddedId === product.product_id
                            ? 'Added'
                            : inCart
                            ? `Add (${inCart.qty} in cart)`
                            : 'Add to Order'}
                        </span>
                      </button>
                    </div>
                  </footer>
                </article>
              );
            })}
          </section>
        ) : (
          /* Marketplace Grid View */
          <section className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 items-stretch">
            {filteredProducts.map((product) => {
              const cls = getStockClassification(product.stock_qty);

              return (
                <article
                  key={product.product_id}
                  onClick={() => navigate('product-detail', { productId: product.product_id })}
                  className="bg-surface border border-outline-variant rounded-[16px] p-3 flex flex-col justify-between gap-2.5 cursor-pointer hover:bg-surface-container-low transition-colors"
                >
                  <div className="relative">
                    <ProductImage product={product} className="w-full h-32 rounded-[12px]" />
                    <span
                      className={`absolute top-2 left-2 px-2 py-0.5 rounded-full font-label text-[10px] font-bold tracking-wide ${cls.solidBadgeClass}`}
                    >
                      {cls.label}
                    </span>
                  </div>

                  <div className="flex-1 flex flex-col justify-between gap-2">
                    <div className="flex flex-col gap-0.5">
                      <h2 className="font-title text-[15px] font-semibold text-on-surface line-clamp-2">
                        {product.name}
                      </h2>
                      <p className="font-mono text-[12px] text-on-surface-variant">
                        {product.sku_barcode}
                      </p>
                    </div>
                    <div className="flex flex-col gap-1 pt-1.5 border-t border-outline-variant">
                      <div className="flex items-baseline justify-between gap-1">
                        <span className="font-headline text-[18px] font-semibold text-primary tabular-nums">
                          ₹{product.b2b_price.toLocaleString('en-IN')}
                        </span>
                        <span className="font-label text-[11px] text-on-surface-variant tabular-nums">
                          MOQ {product.min_order_qty}
                        </span>
                      </div>
                      <span className={`font-label text-[12px] tabular-nums ${cls.textClass}`}>
                        {product.stock_qty} left · {product.region}
                      </span>
                    </div>
                  </div>
                </article>
              );
            })}
          </section>
        )}
      </div>

      {/* Floating Draft Order Pill */}
      {draftSummary.itemsCount > 0 && (
        <div className="fixed bottom-20 md:bottom-6 left-0 right-0 md:left-56 lg:left-72 px-4 z-20 pointer-events-none">
          <div className="max-w-md mx-auto pointer-events-auto">
            <button
              type="button"
              onClick={() => navigate('new-order')}
              className="w-full flex items-center justify-between bg-accent text-on-accent px-4 py-3 rounded-[16px] shadow-md hover:opacity-95 transition-opacity"
            >
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  shopping_bag
                </span>
                <span className="font-label text-[14px] font-semibold tabular-nums">
                  {draftSummary.itemsCount} {draftSummary.itemsCount === 1 ? 'item' : 'items'} · ₹
                  {draftSummary.totalValue.toLocaleString('en-IN')}
                </span>
              </div>
              <span className="font-label text-[14px] font-semibold flex items-center gap-1">
                <span>Review Order</span>
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  arrow_forward
                </span>
              </span>
            </button>
          </div>
        </div>
      )}
      <BarcodeScannerModal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onOpenProduct={handleOpenScannedProduct}
      />

      {role === 'admin' && (
        <ProductFormModal
          open={addProductOpen}
          product={null}
          onClose={() => setAddProductOpen(false)}
          onSaved={(saved) => navigate('product-detail', { productId: saved.product_id })}
        />
      )}
    </AppShell>
  );
}
