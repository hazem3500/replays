---
story: 1
title: Checkout with a bad coupon
follow: lyrics
---
::verdict[fail] Checkout finishes, but the coupon SPRING10 is rejected: its lookup answers 404 and the order goes in without it.

::counter{series=network.failed agg=count label="Failed requests" good=zero}
::counter{series=console.errors agg=count label="Console errors" good=zero}
::counter{series=perf.interactions agg=latest label="Last slow input"}

::track{series="steps network.failed console.errors"}

::moment[0:00.0]{step=0 tab=network} The shop loads
Four requests in the first moment, all 200: the page, its style, its script and `/api/products`.

::moment[0:02.9]{step=4} Tea and a mug go into the cart
Adding the mug takes 72 ms to respond, the first slow input in the run.
::still[0:03.8] Two items in the cart

::moment[0:04.5]{step=8 tab=network} The cart opens on the checkout page
Three requests at [0:04.5](#t=0:04.5), all 200. Nothing fails yet.

::moment[0:06.1]{step=12} The shopper types SPRING10

::moment[0:07.1]{step=14 tab=network filter=failed} The coupon lookup fails
`GET /api/coupons/SPRING10` answers 404 in 7 ms.
The console logs it twice: a warning, then the error "Coupon service answered 404".
::still[0:07.3] The coupon error under the field
::action[Show the console error]{seek=0:07.2 tab=console filter=error}

:::when{from=0:07.1 to=0:08.6}
The lookup reached the server and was told the code does not exist. Check the coupon seed data before the checkout code.
::action[Mark this for a teammate]{do=note}
:::

::moment[0:08.6]{step=16} The order is placed without the coupon
Placing the order blocks the page for 182 ms, the longest task in the run.

::chart{series=network.requests agg=count bucket=250ms label="Requests over time"}
::chart{series=perf.interactions agg=latest bucket=250ms label="Input delay"}
::chart{series=perf.fps agg=latest label="Frame rate"}

You are at {{currentTime}} of {{duration}}, step {{currentStep.index}}: {{currentStep.label}}. Playback is {{playing}}.

::note[0:07.2]{by=agent id=n-seed} The code reached the server, so the form and the request are fine; the data is not.
