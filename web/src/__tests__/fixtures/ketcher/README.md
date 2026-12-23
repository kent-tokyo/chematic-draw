`corpus.json.gz`: 600 KET files from the test data of [Ketcher](https://github.com/epam/ketcher)
(`ketcher-autotests/tests/test-data`, Apache License 2.0, see `LICENSE-KETCHER.txt`),
minified into one object keyed by path. Only files made of molecules, with no
monomers or R-group definitions. Files with S-groups, stereo labels, query
features and several molecules were picked first.

`cdx-corpus.json.gz`: the ChemDraw binary (CDX) files from the same test data
that are under 6 KB, as base64 keyed by path.
