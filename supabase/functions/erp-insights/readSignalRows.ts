type Page<T> = { data: T[] | null; error: unknown; count: number | null };

export async function readSignalRows<T>(readPage: (start: number, end: number) => PromiseLike<Page<T>>) {
  const data: T[] = [];
  do {
    const page = await readPage(data.length, data.length + 499);
    if (page.error) return { data: null, error: page.error };
    if (typeof page.count !== "number" || (!page.data?.length && data.length < page.count)) {
      return { data: null, error: new Error("Incomplete signal data") };
    }
    data.push(...(page.data ?? []));
    if (data.length >= page.count) return { data, error: null };
  } while (true);
}
