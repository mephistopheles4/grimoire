# A groundtrack page carries its assets

A reader can open a groundtrack page from disk or pass it to another person.
The renderer inlines the flightpath data, shared module, viewer, Vellum and
the vendored fonts into one HTML file. The page needs no service or network
request to open.

A CDN would make the same file smaller but makes it depend on a network and
on a host the reader may be unable to reach. Inlining makes each page larger
and leaves the vendored assets to maintain and license with the skill. See
[Vellum's source and licence notes](../../skills/groundtrack/assets/VELLUM.md)
and the [rendering rules](../security/rendering.md#the-pages-make-no-network-request).
