(function () {
    var EMPTY_MESSAGE = "該当する商品が見つかりませんでした";
    var MAX_RESULTS = 10;

    function normalize(value) {
        return String(value || "")
            .normalize("NFKC")
            .toLowerCase()
            .replace(/α/g, "alpha")
            .replace(/[\s\u3000]+/g, "");
    }

    function stripJoiners(value) {
        return value.replace(/[-‐‑‒–—―ー－_./]/g, "");
    }

    function matchesQuery(haystack, query) {
        var text = normalize(haystack);
        var needle = normalize(query);
        if (!needle) return false;
        if (text.indexOf(needle) !== -1) return true;
        var compactNeedle = stripJoiners(needle);
        return compactNeedle !== "" && stripJoiners(text).indexOf(compactNeedle) !== -1;
    }

    function itemHaystack(item) {
        return [
            item.name,
            item.nameJa,
            (item.codes || []).join(" "),
            item.keywords,
            item.category
        ].join(" ");
    }

    function scoreItem(item, query) {
        var needle = normalize(query);
        var compactNeedle = stripJoiners(needle);
        var codes = item.codes || [];
        var i;

        for (i = 0; i < codes.length; i += 1) {
            var code = normalize(codes[i]);
            var compactCode = stripJoiners(code);
            if (code === needle || compactCode === compactNeedle) return 100;
            if (code.indexOf(needle) === 0 || compactCode.indexOf(compactNeedle) === 0) return 90;
            if (code.indexOf(needle) !== -1 || compactCode.indexOf(compactNeedle) !== -1) return 80;
        }

        var name = normalize(item.name);
        var nameJa = normalize(item.nameJa);
        if (name === needle || nameJa === needle) return 75;
        if (name.indexOf(needle) === 0 || nameJa.indexOf(needle) === 0) return 70;
        if (name.indexOf(needle) !== -1 || nameJa.indexOf(needle) !== -1) return 60;
        if (matchesQuery(item.category, query)) return item.kind === "category" ? 55 : 40;
        if (matchesQuery(itemHaystack(item), query)) return 30;
        return 0;
    }

    function searchCatalog(catalog, query) {
        return catalog
            .map(function (item) {
                return { item: item, score: scoreItem(item, query) };
            })
            .filter(function (entry) {
                return entry.score > 0;
            })
            .sort(function (a, b) {
                if (b.score !== a.score) return b.score - a.score;
                if (a.item.kind !== b.item.kind) return a.item.kind === "category" ? -1 : 1;
                return String(a.item.name).localeCompare(String(b.item.name), "ja");
            })
            .slice(0, MAX_RESULTS)
            .map(function (entry) {
                return entry.item;
            });
    }

    function init() {
        var root = document.querySelector("[data-product-index]");
        var input = document.getElementById("product-index-input");
        var list = document.getElementById("product-index-list");
        var empty = root ? root.querySelector(".product-index-empty") : null;
        var catalog = window.SUNRAY_PRODUCT_CATALOG || [];
        if (!root || !input || !list || !empty || !catalog.length) return;

        empty.textContent = EMPTY_MESSAGE;
        var activeIndex = -1;
        var currentResults = [];

        function setExpanded(open) {
            input.setAttribute("aria-expanded", open ? "true" : "false");
        }

        function hidePanel() {
            list.hidden = true;
            empty.hidden = true;
            list.innerHTML = "";
            currentResults = [];
            activeIndex = -1;
            input.removeAttribute("aria-activedescendant");
            setExpanded(false);
        }

        function optionId(index) {
            return "product-index-option-" + index;
        }

        function renderResults(results) {
            currentResults = results;
            activeIndex = results.length ? 0 : -1;
            list.innerHTML = "";

            results.forEach(function (item, index) {
                var option = document.createElement("li");
                option.id = optionId(index);
                option.className = "product-index-option";
                option.setAttribute("role", "option");
                option.setAttribute("aria-selected", index === activeIndex ? "true" : "false");
                option.classList.toggle("is-active", index === activeIndex);
                option.dataset.href = item.href;

                var title = document.createElement("span");
                title.className = "product-index-option-title";
                title.textContent = item.name;

                var meta = document.createElement("span");
                meta.className = "product-index-option-meta";
                var bits = [];
                if (item.nameJa) bits.push(item.nameJa);
                if (item.codes && item.codes.length) bits.push(item.codes.join(" / "));
                if (item.kind !== "category" && item.category) bits.push(item.category);
                meta.textContent = bits.join(" · ");

                option.appendChild(title);
                option.appendChild(meta);
                list.appendChild(option);
            });

            if (results.length) {
                list.hidden = false;
                empty.hidden = true;
                setExpanded(true);
                input.setAttribute("aria-activedescendant", optionId(activeIndex));
            } else {
                list.hidden = true;
                empty.hidden = false;
                setExpanded(true);
                input.removeAttribute("aria-activedescendant");
            }
        }

        function highlight(index) {
            var options = list.querySelectorAll(".product-index-option");
            if (!options.length) return;
            if (index < 0) index = options.length - 1;
            if (index >= options.length) index = 0;
            activeIndex = index;
            Array.prototype.forEach.call(options, function (option, i) {
                var selected = i === activeIndex;
                option.setAttribute("aria-selected", selected ? "true" : "false");
                option.classList.toggle("is-active", selected);
                if (selected) {
                    input.setAttribute("aria-activedescendant", option.id);
                    option.scrollIntoView({ block: "nearest" });
                }
            });
        }

        function goTo(item) {
            if (!item || !item.href) return;
            window.location.href = item.href;
        }

        function applySearch() {
            var query = input.value;
            if (!normalize(query)) {
                hidePanel();
                return;
            }
            renderResults(searchCatalog(catalog, query));
            if (currentResults.length) highlight(0);
        }

        input.addEventListener("input", applySearch);
        input.addEventListener("compositionend", applySearch);
        input.addEventListener("focus", function () {
            if (normalize(input.value)) applySearch();
        });

        input.addEventListener("keydown", function (event) {
            if (event.key === "ArrowDown") {
                event.preventDefault();
                if (list.hidden && normalize(input.value)) applySearch();
                else highlight(activeIndex + 1);
            } else if (event.key === "ArrowUp") {
                event.preventDefault();
                if (!list.hidden) highlight(activeIndex - 1);
            } else if (event.key === "Enter") {
                event.preventDefault();
                if (currentResults.length) {
                    goTo(currentResults[Math.max(activeIndex, 0)]);
                }
            } else if (event.key === "Escape") {
                hidePanel();
            }
        });

        list.addEventListener("pointerdown", function (event) {
            var option = event.target.closest(".product-index-option");
            if (!option) return;
            event.preventDefault();
            var index = Array.prototype.indexOf.call(list.children, option);
            goTo(currentResults[index]);
        });

        document.addEventListener("pointerdown", function (event) {
            if (!root.contains(event.target)) hidePanel();
        });
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init);
    } else {
        init();
    }
})();
