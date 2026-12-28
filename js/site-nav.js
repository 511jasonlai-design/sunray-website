(function () {
    var toggle = document.getElementById("site-menu-toggle");
    var menu = document.getElementById("site-phone-menu");
    if (!toggle || !menu) return;

    function setOpen(open) {
        toggle.setAttribute("aria-expanded", open ? "true" : "false");
        toggle.setAttribute("aria-label", open ? "メニューを閉じる" : "メニューを開く");
        toggle.classList.toggle("is-open", open);
        menu.hidden = !open;
        document.body.classList.toggle("site-menu-open", open);
    }

    toggle.addEventListener("click", function () {
        setOpen(menu.hidden);
    });

    menu.addEventListener("click", function (event) {
        if (event.target.closest("a")) setOpen(false);
    });

    document.addEventListener("keydown", function (event) {
        if (event.key === "Escape") setOpen(false);
    });

    window.addEventListener("resize", function () {
        if (window.innerWidth >= 768) setOpen(false);
    });
})();
